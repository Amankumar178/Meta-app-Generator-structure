import express from 'express';
import cors from 'cors';
import { dbGet, dbRun, dbAll, initSystemTables } from './database/db.js';
import { seedDatabase } from './database/seed.js';
import { validateAndNormalizeConfig, validateAndNormalizeRecord } from './runtime/schemaValidator.js';
import { executeWorkflows, setWorkflowConfig } from './runtime/workflowEngine.js';

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());

// In-memory log of schema deviations and warning logs
let systemLogs = [];

function addSystemLog(type, message, details = '') {
  systemLogs.unshift({
    timestamp: new Date().toISOString(),
    type, // 'config' | 'validation' | 'workflow' | 'system'
    message,
    details
  });
  // Keep last 100 logs
  if (systemLogs.length > 100) {
    systemLogs = systemLogs.slice(0, 100);
  }
}

// Active Configuration state
let activeConfig = null;

// Initialize app and load configuration
async function startApp() {
  try {
    await initSystemTables();
    await seedDatabase();

    // Load active config
    const configRow = await dbGet('SELECT config_json FROM _config WHERE id = ?', ['active']);
    if (configRow) {
      const parsed = JSON.parse(configRow.config_json);
      // Validate and normalize loaded config
      const { config, warnings } = validateAndNormalizeConfig(parsed);
      activeConfig = config;
      setWorkflowConfig(config);
      
      warnings.forEach((w) => addSystemLog('config', w));
      console.log('Active configuration loaded and validated.');
    } else {
      console.error('No configuration found even after seeding!');
    }
  } catch (error) {
    console.error('Failed to initialize server application:', error);
    addSystemLog('system', 'Database initialization failed', error.message);
  }
}

// Helper: Extract user role from token
function getRoleFromToken(token) {
  if (!token) return 'Viewer'; // Default to lowest role if not logged in
  if (token.startsWith('token-')) {
    const parts = token.split('-');
    return parts[1] || 'Viewer'; // e.g. "token-Admin-1" -> "Admin"
  }
  return 'Viewer';
}

// Helper: Check RBAC permissions
function checkPermission(role, collection, action) {
  if (!activeConfig) return false;
  
  // If auth is disabled, let everyone perform any action
  if (!activeConfig.auth || !activeConfig.auth.enabled) {
    return true;
  }

  const permissions = activeConfig.auth.permissions || {};
  const collectionPerms = permissions[collection];

  // If no permissions defined for collection, fallback to admin-only write, reader read
  if (!collectionPerms) {
    if (role === 'Admin') return true;
    if (role === 'Member' && action === 'read') return true;
    if (role === 'Viewer' && action === 'read') return true;
    return false;
  }

  const rolePerms = collectionPerms[role] || [];
  return rolePerms.includes(action);
}

// --- SYSTEM LOGS ENDPOINT ---
app.get('/api/logs', (req, res) => {
  res.json({ logs: systemLogs });
});

app.post('/api/logs/clear', (req, res) => {
  systemLogs = [];
  res.json({ success: true });
});

// --- AUTH ENDPOINTS ---
app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required' });
  }

  try {
    const user = await dbGet('SELECT * FROM _users WHERE username = ? AND password = ?', [username, password]);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }

    const token = `token-${user.role}-${user.id}`;
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  const { username, password, role } = req.body;
  if (!username || !password || !role) {
    return res.status(400).json({ error: 'Username, password and role are required' });
  }

  try {
    // Validate role
    const allowedRoles = activeConfig?.auth?.roles || ['Admin', 'Member', 'Viewer'];
    if (!allowedRoles.includes(role)) {
      return res.status(400).json({ error: `Invalid role. Allowed roles: ${allowedRoles.join(', ')}` });
    }

    const id = `usr_${Math.random().toString(36).substr(2, 9)}`;
    await dbRun(
      'INSERT INTO _users (id, username, password, role, createdAt) VALUES (?, ?, ?, ?, ?)',
      [id, username, password, role, new Date().toISOString()]
    );

    res.json({ success: true, message: 'User registered successfully' });
  } catch (error) {
    if (error.message.includes('UNIQUE')) {
      return res.status(400).json({ error: 'Username already exists' });
    }
    res.status(500).json({ error: error.message });
  }
});

// --- CONFIGURATION ENDPOINTS ---
app.get('/api/config', (req, res) => {
  res.json({
    config: activeConfig,
    systemLogsCount: systemLogs.length
  });
});

app.post('/api/config', async (req, res) => {
  const { config: rawConfig } = req.body;
  
  try {
    const { config, warnings } = validateAndNormalizeConfig(rawConfig);
    
    // Write new config to database
    await dbRun(
      'INSERT OR REPLACE INTO _config (id, config_json, updatedAt) VALUES (?, ?, ?)',
      ['active', JSON.stringify(config), new Date().toISOString()]
    );

    // Sync schema with SQLite (automatically runs alter tables if necessary)
    await seedDatabase(); // Re-sync and load
    
    // Update server state
    activeConfig = config;
    setWorkflowConfig(config);

    // Save warning logs
    warnings.forEach((w) => addSystemLog('config', w));

    res.json({
      success: true,
      config,
      warnings,
      message: 'Configuration updated and schema synced successfully.'
    });
  } catch (error) {
    addSystemLog('config', 'Failed to update configuration', error.message);
    res.status(400).json({ error: 'Failed to update configuration', details: error.message });
  }
});

// --- DYNAMIC DATA API (CRUD) ---

// Middleware to check permissions
function authMiddleware(action) {
  return (req, res, next) => {
    const collection = req.params.collection;
    const token = req.headers.authorization;
    const role = getRoleFromToken(token);

    if (!checkPermission(role, collection, action)) {
      addSystemLog('system', `Permission denied for role "${role}" on collection "${collection}" (action: ${action})`);
      return res.status(403).json({ error: `Permission denied. Role "${role}" cannot ${action} "${collection}".` });
    }
    req.userRole = role;
    next();
  };
}

// GET all records in a collection
app.get('/api/db/:collection', authMiddleware('read'), async (req, res) => {
  const { collection } = req.params;
  const colSchema = activeConfig?.collections?.find(c => c.name === collection);
  
  if (!colSchema) {
    return res.status(404).json({ error: `Collection "${collection}" not found in current config.` });
  }

  try {
    const rows = await dbAll(`SELECT * FROM "${collection}"`);
    
    // Parse metadata
    const parsedRows = rows.map((row) => {
      let metadata = {};
      if (row._metadata) {
        try {
          metadata = JSON.parse(row._metadata);
        } catch (e) {
          // ignore
        }
      }
      const { _metadata, ...cleanRow } = row;
      return { ...cleanRow, ...metadata, _metadata: metadata };
    });

    res.json(parsedRows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST (create) a new record
app.post('/api/db/:collection', authMiddleware('create'), async (req, res) => {
  const { collection } = req.params;
  const colSchema = activeConfig?.collections?.find(c => c.name === collection);
  
  if (!colSchema) {
    return res.status(404).json({ error: `Collection "${collection}" not found in current config.` });
  }

  try {
    const { record: normalizedRec, warnings } = validateAndNormalizeRecord(colSchema, req.body);
    
    // Log warnings
    warnings.forEach((warn) => addSystemLog('validation', `[${collection}] ${warn}`));

    // Save record to SQLite
    const keys = Object.keys(normalizedRec);
    const placeHolders = keys.map(() => '?').join(', ');
    const columns = keys.map((k) => `"${k}"`).join(', ');
    const values = keys.map((k) => normalizedRec[k]);

    const query = `INSERT INTO "${collection}" (${columns}) VALUES (${placeHolders})`;
    await dbRun(query, values);

    // Trigger workflows
    const workflowLogs = await executeWorkflows('create', collection, normalizedRec);
    workflowLogs.forEach(log => addSystemLog('workflow', log));

    // Return the response, converting _metadata back to object for client
    const { _metadata, ...cleanRec } = normalizedRec;
    const finalRec = { ...cleanRec, ...JSON.parse(_metadata), _metadata: JSON.parse(_metadata) };

    res.status(201).json({
      record: finalRec,
      warnings,
      workflowLogs
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT (update) an existing record
app.put('/api/db/:collection/:id', authMiddleware('update'), async (req, res) => {
  const { collection, id } = req.params;
  const colSchema = activeConfig?.collections?.find(c => c.name === collection);

  if (!colSchema) {
    return res.status(404).json({ error: `Collection "${collection}" not found in config.` });
  }

  try {
    // Check if record exists
    const oldRow = await dbGet(`SELECT * FROM "${collection}" WHERE id = ?`, [id]);
    if (!oldRow) {
      return res.status(404).json({ error: `Record with id "${id}" not found in "${collection}".` });
    }

    const oldMetadata = oldRow._metadata ? JSON.parse(oldRow._metadata) : {};
    const oldRecord = { ...oldRow, ...oldMetadata };

    // Merge existing and new payload for validation
    const mergedPayload = { ...oldRecord, ...req.body, id };
    const { record: normalizedRec, warnings } = validateAndNormalizeRecord(colSchema, mergedPayload);

    // Log warnings
    warnings.forEach((warn) => addSystemLog('validation', `[${collection}] ${warn}`));

    // Update SQLite database
    const keys = Object.keys(normalizedRec).filter(k => k !== 'id');
    const setClause = keys.map(k => `"${k}" = ?`).join(', ');
    const values = keys.map(k => normalizedRec[k]);
    values.push(id);

    const query = `UPDATE "${collection}" SET ${setClause} WHERE id = ?`;
    await dbRun(query, values);

    // Trigger workflows
    const workflowLogs = await executeWorkflows('update', collection, normalizedRec, oldRecord);
    workflowLogs.forEach(log => addSystemLog('workflow', log));

    // Formulate final response record
    const { _metadata, ...cleanRec } = normalizedRec;
    const finalRec = { ...cleanRec, ...JSON.parse(_metadata), _metadata: JSON.parse(_metadata) };

    res.json({
      record: finalRec,
      warnings,
      workflowLogs
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE a record
app.delete('/api/db/:collection/:id', authMiddleware('delete'), async (req, res) => {
  const { collection, id } = req.params;
  const colSchema = activeConfig?.collections?.find(c => c.name === collection);

  if (!colSchema) {
    return res.status(404).json({ error: `Collection "${collection}" not found.` });
  }

  try {
    const oldRow = await dbGet(`SELECT * FROM "${collection}" WHERE id = ?`, [id]);
    if (!oldRow) {
      return res.status(404).json({ error: `Record with id "${id}" not found.` });
    }

    const oldMetadata = oldRow._metadata ? JSON.parse(oldRow._metadata) : {};
    const oldRecord = { ...oldRow, ...oldMetadata };

    await dbRun(`DELETE FROM "${collection}" WHERE id = ?`, [id]);

    // Trigger workflows
    const workflowLogs = await executeWorkflows('delete', collection, oldRecord);
    workflowLogs.forEach(log => addSystemLog('workflow', log));

    res.json({
      success: true,
      workflowLogs
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- CSV IMPORT (BATCH INSERT) ---
app.post('/api/db/:collection/import', authMiddleware('create'), async (req, res) => {
  const { collection } = req.params;
  const { records } = req.body; // Expects array of raw JSON objects mapped from CSV client-side

  const colSchema = activeConfig?.collections?.find(c => c.name === collection);
  if (!colSchema) {
    return res.status(404).json({ error: `Collection "${collection}" not found.` });
  }

  if (!records || !Array.isArray(records)) {
    return res.status(400).json({ error: 'Expected "records" to be an array of objects.' });
  }

  const importResults = {
    inserted: 0,
    warningsCount: 0,
    errors: []
  };

  try {
    // Insert inside SQLite transactions would be best, or simple sequential loop
    // To ensure workflow hooks trigger correctly, we will run the sequential inserts
    for (const recordData of records) {
      try {
        const { record: normalizedRec, warnings } = validateAndNormalizeRecord(colSchema, recordData);
        
        // Log validation warnings
        warnings.forEach((warn) => {
          importResults.warningsCount++;
          addSystemLog('validation', `[CSV Import - ${collection}] ${warn}`);
        });

        // Save
        const keys = Object.keys(normalizedRec);
        const placeHolders = keys.map(() => '?').join(', ');
        const columns = keys.map((k) => `"${k}"`).join(', ');
        const values = keys.map((k) => normalizedRec[k]);

        const query = `INSERT INTO "${collection}" (${columns}) VALUES (${placeHolders})`;
        await dbRun(query, values);

        // Workflows
        const workflowLogs = await executeWorkflows('create', collection, normalizedRec);
        workflowLogs.forEach(log => addSystemLog('workflow', log));

        importResults.inserted++;
      } catch (err) {
        importResults.errors.push({ record: recordData, error: err.message });
        addSystemLog('system', `[CSV Import Error - ${collection}] ${err.message}`);
      }
    }

    res.json({
      success: true,
      summary: importResults
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- NOTIFICATIONS API ---
app.get('/api/notifications', async (req, res) => {
  try {
    const rows = await dbAll('SELECT * FROM _notifications ORDER BY createdAt DESC');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notifications/:id/read', async (req, res) => {
  const { id } = req.params;
  try {
    await dbRun('UPDATE _notifications SET read = 1 WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/notifications/clear', async (req, res) => {
  try {
    await dbRun('DELETE FROM _notifications');
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Backend Server running on port ${PORT}`);
  startApp();
});
