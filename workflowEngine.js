import { dbRun, dbGet } from '../database/db.js';
import { validateAndNormalizeRecord } from './schemaValidator.js';

// Global reference to active configuration. Set by server.js.
let activeConfig = null;

export function setWorkflowConfig(config) {
  activeConfig = config;
}

/**
 * Main entrance to execute workflows triggered by a database write event.
 * Handles recursion depth to prevent infinite trigger loops.
 */
export async function executeWorkflows(event, collectionName, record, previousRecord = null, depth = 0) {
  if (depth > 5) {
    console.warn('Workflow engine depth limit reached. Aborting to prevent infinite loop.');
    return [];
  }

  if (!activeConfig || !activeConfig.workflows || !Array.isArray(activeConfig.workflows)) {
    return [];
  }

  const logs = [];
  const workflowsToRun = activeConfig.workflows.filter((wf) => {
    return (
      wf.trigger &&
      wf.trigger.collection === collectionName &&
      wf.trigger.event === event
    );
  });

  for (const wf of workflowsToRun) {
    try {
      const conditionMatch = evaluateConditions(wf.conditions || [], record, previousRecord);
      if (!conditionMatch) continue;

      console.log(`Running workflow: ${wf.id} (${wf.trigger.event} on ${wf.trigger.collection})`);
      logs.push(`Running workflow: ${wf.id}`);

      for (const action of wf.actions || []) {
        await executeAction(action, record, depth, logs);
      }
    } catch (err) {
      console.error(`Workflow ${wf.id} failed:`, err);
      logs.push(`Workflow ${wf.id} failed: ${err.message}`);
    }
  }

  return logs;
}

/**
 * Evaluates all workflow conditions against the record state.
 */
function evaluateConditions(conditions, record, previousRecord) {
  if (conditions.length === 0) return true;

  return conditions.every((cond) => {
    const { field, operator, value } = cond;
    if (!field) return false;

    const currentValue = record[field];
    const prevValue = previousRecord ? previousRecord[field] : undefined;

    switch (operator) {
      case 'equals':
        return String(currentValue) === String(value);
      case 'not_equals':
        return String(currentValue) !== String(value);
      case 'changed_to':
        return String(currentValue) === String(value) && String(prevValue) !== String(value);
      case 'is_empty':
        return currentValue === undefined || currentValue === null || currentValue === '';
      case 'is_not_empty':
        return currentValue !== undefined && currentValue !== null && currentValue !== '';
      default:
        return false;
    }
  });
}

/**
 * Resolves a template string containing double braces, e.g., "Hi {{title}}"
 */
function resolveTemplate(templateStr, record) {
  if (!templateStr || typeof templateStr !== 'string') return templateStr;
  
  return templateStr.replace(/\{\{([^}]+)\}\}/g, (match, key) => {
    const trimmedKey = key.trim();
    if (trimmedKey === 'current_time') {
      return new Date().toISOString();
    }
    return record[trimmedKey] !== undefined ? String(record[trimmedKey]) : '';
  });
}

/**
 * Executes a single workflow action
 */
async function executeAction(action, record, depth, logs) {
  switch (action.type) {
    case 'notification': {
      const message = resolveTemplate(action.message, record);
      const id = `notif_${Math.random().toString(36).substr(2, 9)}`;
      await dbRun(
        'INSERT INTO _notifications (id, message, read, createdAt) VALUES (?, ?, 0, ?)',
        [id, message, new Date().toISOString()]
      );
      console.log(`[Workflow Action] Notification created: "${message}"`);
      logs.push(`Action: Sent Notification -> "${message}"`);
      break;
    }

    case 'create_record': {
      const targetColName = action.collection;
      if (!targetColName) {
        console.warn('create_record action missing collection name');
        break;
      }

      const collectionSchema = activeConfig.collections.find((c) => c.name === targetColName);
      if (!collectionSchema) {
        console.warn(`create_record action references non-existent collection: "${targetColName}"`);
        break;
      }

      // Resolve variables in action data payload
      const payload = {};
      if (action.data && typeof action.data === 'object') {
        Object.keys(action.data).forEach((k) => {
          payload[k] = resolveTemplate(action.data[k], record);
        });
      }

      // Normalize record
      const { record: validatedRec, warnings } = validateAndNormalizeRecord(collectionSchema, payload);
      
      // Save warnings to logs
      warnings.forEach(w => logs.push(`Validation Warning on action insert: ${w}`));

      // Generate DB insert SQL dynamically
      const keys = Object.keys(validatedRec);
      const placeHolders = keys.map(() => '?').join(', ');
      const columns = keys.map((k) => `"${k}"`).join(', ');
      const values = keys.map((k) => validatedRec[k]);

      const insertQuery = `INSERT INTO "${targetColName}" (${columns}) VALUES (${placeHolders})`;
      await dbRun(insertQuery, values);
      
      logs.push(`Action: Inserted record in "${targetColName}" (id: ${validatedRec.id})`);

      // Trigger workflows for the target collection recursively!
      const nextLogs = await executeWorkflows('create', targetColName, validatedRec, null, depth + 1);
      logs.push(...nextLogs);
      break;
    }

    default:
      console.warn(`Unknown action type: ${action.type}`);
  }
}
