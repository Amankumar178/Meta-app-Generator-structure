import sqlite3 from 'sqlite3';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dbPath = join(__dirname, 'meta_app.db');

const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('Failed to connect to SQLite database:', err);
  } else {
    console.log('Connected to SQLite database at:', dbPath);
  }
});

// Helper functions to wrap sqlite3 with promises
export function dbRun(query, params = []) {
  return new Promise((resolve, reject) => {
    db.run(query, params, function (err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

export function dbGet(query, params = []) {
  return new Promise((resolve, reject) => {
    db.get(query, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

export function dbAll(query, params = []) {
  return new Promise((resolve, reject) => {
    db.all(query, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// Map configuration field types to SQLite types
function mapTypeToSQLite(type) {
  switch (type) {
    case 'number':
      return 'REAL';
    case 'boolean':
      return 'INTEGER';
    default:
      return 'TEXT';
  }
}

// Get standard default value based on type
function getSQLDefault(field) {
  if (field.default !== undefined) {
    if (typeof field.default === 'string') {
      return `'${field.default.replace(/'/g, "''")}'`;
    }
    return field.default;
  }
  
  switch (field.type) {
    case 'number':
      return '0';
    case 'boolean':
      return '0';
    default:
      return "''";
  }
}

// Initialize system tables (config, users, notifications)
export async function initSystemTables() {
  // Config table
  await dbRun(`
    CREATE TABLE IF NOT EXISTS _config (
      id TEXT PRIMARY KEY,
      config_json TEXT,
      updatedAt TEXT
    )
  `);

  // Users table
  await dbRun(`
    CREATE TABLE IF NOT EXISTS _users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE,
      password TEXT,
      role TEXT,
      createdAt TEXT
    )
  `);

  // Notifications table
  await dbRun(`
    CREATE TABLE IF NOT EXISTS _notifications (
      id TEXT PRIMARY KEY,
      message TEXT,
      read INTEGER DEFAULT 0,
      createdAt TEXT
    )
  `);
  
  console.log('System tables initialized.');
}

// Dynamically sync schema based on app configuration
export async function syncSchema(config) {
  try {
    await initSystemTables();
    
    if (!config || !config.collections || !Array.isArray(config.collections)) {
      console.log('No collections to sync.');
      return;
    }

    for (const collection of config.collections) {
      const tableName = collection.name;
      if (!tableName || typeof tableName !== 'string') continue;

      // Clean field definitions
      const fields = collection.fields || [];

      // Check if table exists
      const tableCheck = await dbGet(
        "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
        [tableName]
      );

      if (!tableCheck) {
        // Build CREATE TABLE query
        // Every table gets id, _metadata (for schema-less/unknown data), and fields
        const columnDefs = [
          'id TEXT PRIMARY KEY',
          '_metadata TEXT'
        ];

        for (const field of fields) {
          if (!field.name || field.name === 'id' || field.name === '_metadata') continue;
          const sqlType = mapTypeToSQLite(field.type);
          const defaultValue = getSQLDefault(field);
          columnDefs.push(`"${field.name}" ${sqlType} DEFAULT ${defaultValue}`);
        }

        const createQuery = `CREATE TABLE "${tableName}" (${columnDefs.join(', ')})`;
        console.log(`Creating table ${tableName}:`, createQuery);
        await dbRun(createQuery);
      } else {
        // Table exists, check if any columns need to be added
        const pragmaInfo = await dbAll(`PRAGMA table_info("${tableName}")`);
        const existingColumns = pragmaInfo.map((col) => col.name);

        // Check if _metadata exists (in case table was created differently before)
        if (!existingColumns.includes('_metadata')) {
          await dbRun(`ALTER TABLE "${tableName}" ADD COLUMN _metadata TEXT DEFAULT '{}'`);
          console.log(`Added fallback _metadata column to table ${tableName}`);
        }

        // Add any missing columns
        for (const field of fields) {
          if (!field.name || field.name === 'id' || field.name === '_metadata') continue;
          if (!existingColumns.includes(field.name)) {
            const sqlType = mapTypeToSQLite(field.type);
            const defaultValue = getSQLDefault(field);
            const alterQuery = `ALTER TABLE "${tableName}" ADD COLUMN "${field.name}" ${sqlType} DEFAULT ${defaultValue}`;
            console.log(`Altering table ${tableName}:`, alterQuery);
            await dbRun(alterQuery);
          }
        }
      }
    }
    console.log('Database schema synchronized successfully.');
  } catch (error) {
    console.error('Failed to sync schema:', error);
    throw error;
  }
}
