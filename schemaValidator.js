/**
 * Validates and normalizes the full JSON application configuration.
 * Returns the normalized config and an array of warning logs.
 */
export function validateAndNormalizeConfig(rawConfig) {
  const warnings = [];
  let config = {};

  if (!rawConfig) {
    warnings.push('Received empty configuration. Initializing default layout.');
    rawConfig = {};
  }

  // Ensure JSON parsing safety if string is provided
  if (typeof rawConfig === 'string') {
    try {
      config = JSON.parse(rawConfig);
    } catch (e) {
      warnings.push('Invalid JSON syntax in configuration. Using empty structure.');
      config = {};
    }
  } else {
    config = JSON.parse(JSON.stringify(rawConfig)); // Deep copy
  }

  // App Name
  if (!config.appName || typeof config.appName !== 'string') {
    warnings.push('appName is missing or invalid. Set to default: "Generated Portal".');
    config.appName = "Generated Portal";
  }

  // Theme
  if (!config.theme || typeof config.theme !== 'object') {
    warnings.push('theme object is missing. Initializing standard theme.');
    config.theme = { primary: '#8b5cf6', background: 'dark', logoText: 'GP' };
  } else {
    config.theme.primary = config.theme.primary || '#8b5cf6';
    config.theme.background = config.theme.background || 'dark';
    config.theme.logoText = config.theme.logoText || 'GP';
  }

  // Auth Configuration
  if (!config.auth || typeof config.auth !== 'object') {
    warnings.push('auth object is missing. Defaulting to disabled authorization.');
    config.auth = { enabled: false, roles: ['Admin'], permissions: {} };
  } else {
    config.auth.enabled = !!config.auth.enabled;
    config.auth.roles = Array.isArray(config.auth.roles) ? config.auth.roles : ['Admin'];
    config.auth.permissions = typeof config.auth.permissions === 'object' ? config.auth.permissions : {};
  }

  // Collections
  if (!config.collections || !Array.isArray(config.collections)) {
    warnings.push('collections is missing or not an array. Initializing empty collection set.');
    config.collections = [];
  } else {
    const sanitizedCollections = [];
    const seenCollectionNames = new Set();

    config.collections.forEach((col, idx) => {
      if (!col || typeof col !== 'object') {
        warnings.push(`Collection at index ${idx} is invalid and was ignored.`);
        return;
      }

      let name = col.name;
      if (!name || typeof name !== 'string') {
        name = `collection_${idx}`;
        warnings.push(`Collection at index ${idx} lacks a name. Coerced to: "${name}".`);
      }

      // SQLite safety: only alphanumeric & underscores
      const safeName = name.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
      if (safeName !== name) {
        warnings.push(`Collection name "${name}" modified for SQLite compatibility: "${safeName}".`);
      }

      if (seenCollectionNames.has(safeName)) {
        warnings.push(`Duplicate collection name "${safeName}" detected. Renamed to: "${safeName}_dup".`);
        col.name = `${safeName}_dup`;
      } else {
        col.name = safeName;
      }
      seenCollectionNames.add(col.name);

      col.label = col.label || col.name.charAt(0).toUpperCase() + col.name.slice(1);
      
      // Fields validation
      if (!col.fields || !Array.isArray(col.fields)) {
        warnings.push(`Collection "${col.name}" fields list is empty or invalid. Auto-added ID column.`);
        col.fields = [];
      }

      const sanitizedFields = [];
      const seenFieldNames = new Set(['id', '_metadata']);

      col.fields.forEach((field, fIdx) => {
        if (!field || typeof field !== 'object' || !field.name) {
          warnings.push(`Field at index ${fIdx} in collection "${col.name}" has no name and was ignored.`);
          return;
        }

        const safeFieldName = field.name.replace(/[^a-zA-Z0-9_]/g, '_');
        if (safeFieldName !== field.name) {
          warnings.push(`Field name "${field.name}" in "${col.name}" changed for SQL safety: "${safeFieldName}".`);
          field.name = safeFieldName;
        }

        if (seenFieldNames.has(field.name)) {
          warnings.push(`Duplicate or reserved field name "${field.name}" in "${col.name}". Ignored.`);
          return;
        }
        seenFieldNames.add(field.name);

        const allowedTypes = ['text', 'number', 'boolean', 'select', 'date'];
        if (!field.type || !allowedTypes.includes(field.type)) {
          warnings.push(`Field "${field.name}" in "${col.name}" has invalid type "${field.type}". Coerced to "text".`);
          field.type = 'text';
        }

        if (field.type === 'select') {
          if (!field.options || !Array.isArray(field.options) || field.options.length === 0) {
            warnings.push(`Select field "${field.name}" in "${col.name}" lacks options list. Defaulted options.`);
            field.options = ['Default'];
          }
        }

        sanitizedFields.push(field);
      });

      col.fields = sanitizedFields;
      sanitizedCollections.push(col);
    });

    config.collections = sanitizedCollections;
  }

  // Views Configuration
  if (!config.views || !Array.isArray(config.views) || config.views.length === 0) {
    warnings.push('views config is empty or missing. Auto-generating table views for all collections.');
    config.views = config.collections.map((col) => ({
      id: `${col.name}_table_view`,
      label: col.label,
      type: 'table',
      collection: col.name,
      features: { csvImport: true, search: true, filter: true, export: true }
    }));
  } else {
    const sanitizedViews = [];
    config.views.forEach((view, idx) => {
      if (!view || typeof view !== 'object') {
        warnings.push(`View at index ${idx} is invalid and was skipped.`);
        return;
      }

      view.id = view.id || `view_${idx}`;
      view.label = view.label || `View ${idx + 1}`;
      
      const allowedViews = ['table', 'dashboard', 'form'];
      if (!view.type || !allowedViews.includes(view.type)) {
        warnings.push(`View "${view.id}" has unknown view type "${view.type}". Defaulted to "table".`);
        view.type = 'table';
      }

      if (view.type === 'table' || view.type === 'form') {
        if (!view.collection) {
          warnings.push(`View "${view.id}" does not specify a target collection. Skipped.`);
          return;
        }
        const collectionExists = config.collections.some(c => c.name === view.collection);
        if (!collectionExists) {
          warnings.push(`View "${view.id}" references non-existent collection "${view.collection}".`);
        }
      }

      sanitizedViews.push(view);
    });
    config.views = sanitizedViews;
  }

  // Workflows Configuration
  if (!config.workflows || !Array.isArray(config.workflows)) {
    config.workflows = [];
  } else {
    const sanitizedWorkflows = [];
    config.workflows.forEach((wf, idx) => {
      if (!wf || typeof wf !== 'object') return;
      wf.id = wf.id || `workflow_${idx}`;
      
      if (!wf.trigger || typeof wf.trigger !== 'object' || !wf.trigger.collection || !wf.trigger.event) {
        warnings.push(`Workflow "${wf.id}" ignored: missing trigger collection or event.`);
        return;
      }
      
      if (!wf.actions || !Array.isArray(wf.actions) || wf.actions.length === 0) {
        warnings.push(`Workflow "${wf.id}" ignored: actions list is empty.`);
        return;
      }

      sanitizedWorkflows.push(wf);
    });
    config.workflows = sanitizedWorkflows;
  }

  return { config, warnings };
}

/**
 * Validates and sanitizes a single data record against a collection's fields definition.
 * Coerces types and handles missing required fields gracefully.
 */
export function validateAndNormalizeRecord(collection, rawRecord) {
  const warnings = [];
  const cleanedRecord = {};
  const metadata = {};

  const record = rawRecord && typeof rawRecord === 'object' ? rawRecord : {};
  const fields = collection.fields || [];

  // Generate ID if missing
  cleanedRecord.id = record.id || `rec_${Math.random().toString(36).substr(2, 9)}`;

  // Parse fields based on definition
  fields.forEach((field) => {
    const value = record[field.name];

    // Check if missing
    if (value === undefined || value === null || value === '') {
      if (field.required) {
        const fallback = getFieldFallback(field);
        cleanedRecord[field.name] = fallback;
        warnings.push(`Field "${field.name}" is required but was missing. Used fallback: "${fallback}".`);
      } else {
        cleanedRecord[field.name] = field.default !== undefined ? field.default : null;
      }
      return;
    }

    // Coerce type and validate
    switch (field.type) {
      case 'number':
        const num = parseFloat(value);
        if (isNaN(num)) {
          const fallback = field.default !== undefined ? field.default : 0;
          cleanedRecord[field.name] = fallback;
          warnings.push(`Field "${field.name}" expected number, got "${value}". Coerced to: ${fallback}.`);
        } else {
          cleanedRecord[field.name] = num;
        }
        break;

      case 'boolean':
        // Coerce boolean-like inputs
        if (typeof value === 'boolean') {
          cleanedRecord[field.name] = value ? 1 : 0;
        } else if (value === 'true' || value === '1' || value === 1) {
          cleanedRecord[field.name] = 1;
        } else {
          cleanedRecord[field.name] = 0;
          if (value !== 'false' && value !== '0' && value !== 0) {
            warnings.push(`Field "${field.name}" expected boolean, got "${value}". Coerced to: false.`);
          }
        }
        break;

      case 'select':
        const options = field.options || [];
        if (!options.includes(value)) {
          const fallback = field.default !== undefined && options.includes(field.default)
            ? field.default
            : (options[0] || 'Default');
          cleanedRecord[field.name] = fallback;
          warnings.push(`Value "${value}" not valid for select field "${field.name}". Coerced to: "${fallback}".`);
        } else {
          cleanedRecord[field.name] = value;
        }
        break;

      case 'date':
        // Check simple ISO-like date format (YYYY-MM-DD)
        const isDateValid = !isNaN(Date.parse(value));
        if (!isDateValid) {
          const today = new Date().toISOString().split('T')[0];
          cleanedRecord[field.name] = today;
          warnings.push(`Invalid date format for field "${field.name}". Coerced to current date: "${today}".`);
        } else {
          cleanedRecord[field.name] = value.split('T')[0]; // Store YYYY-MM-DD
        }
        break;

      default:
        cleanedRecord[field.name] = String(value);
    }
  });

  // Handle schema-less / unknown fields (put in _metadata)
  const schemaFieldNames = new Set(fields.map(f => f.name));
  schemaFieldNames.add('id');
  schemaFieldNames.add('_metadata');

  Object.keys(record).forEach((key) => {
    if (!schemaFieldNames.has(key)) {
      metadata[key] = record[key];
    }
  });

  // Log warning if unknown keys exist
  if (Object.keys(metadata).length > 0) {
    warnings.push(`Unrecognized fields [${Object.keys(metadata).join(', ')}] were stored in database _metadata.`);
  }

  // Merge existing metadata if provided in update payload
  let finalMetadata = metadata;
  if (record._metadata) {
    try {
      const parsedMeta = typeof record._metadata === 'string'
        ? JSON.parse(record._metadata)
        : record._metadata;
      finalMetadata = { ...parsedMeta, ...metadata };
    } catch (e) {
      // Ignore parse failure
    }
  }

  cleanedRecord._metadata = JSON.stringify(finalMetadata);

  return { record: cleanedRecord, warnings };
}

// Helpers
function getFieldFallback(field) {
  if (field.default !== undefined) return field.default;
  switch (field.type) {
    case 'number': return 0;
    case 'boolean': return 0;
    case 'select': return field.options ? field.options[0] : 'Default';
    case 'date': return new Date().toISOString().split('T')[0];
    default: return '';
  }
}
