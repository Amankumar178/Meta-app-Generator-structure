import React, { useState, useEffect } from 'react';

// Preset configurations for demo templates
const presets = {
  tasks: {
    appName: "Zenith Task Portal",
    theme: { primary: "#8b5cf6", background: "dark", logoText: "Z" },
    auth: {
      enabled: true,
      roles: ["Admin", "Member", "Viewer"],
      permissions: {
        "tasks": {
          "Admin": ["create", "read", "update", "delete"],
          "Member": ["create", "read", "update"],
          "Viewer": ["read"]
        },
        "activity_logs": {
          "Admin": ["read", "delete"],
          "Member": ["read"],
          "Viewer": ["read"]
        }
      }
    },
    collections: [
      {
        name: "tasks",
        label: "Project Tasks",
        fields: [
          { name: "title", type: "text", required: true },
          { name: "description", type: "text", default: "No description" },
          { name: "status", type: "select", options: ["Backlog", "Todo", "In Progress", "Completed"], default: "Todo" },
          { name: "priority", type: "select", options: ["Low", "Medium", "High", "Critical"], default: "Medium" },
          { name: "dueDate", type: "date" }
        ]
      },
      {
        name: "activity_logs",
        label: "System Activity",
        fields: [
          { name: "action", type: "text", required: true },
          { name: "details", type: "text", default: "" },
          { name: "timestamp", type: "text" }
        ]
      }
    ],
    views: [
      {
        id: "summary_dashboard",
        label: "Executive Dashboard",
        type: "dashboard",
        widgets: [
          { id: "stat_total", type: "stat", label: "Total Tasks", collection: "tasks", operation: "count" },
          { id: "stat_todo", type: "stat", label: "Tasks To Do", collection: "tasks", operation: "count", filter: { status: "Todo" } },
          { id: "stat_in_progress", type: "stat", label: "In Progress", collection: "tasks", operation: "count", filter: { status: "In Progress" } },
          { id: "stat_completed", type: "stat", label: "Completed", collection: "tasks", operation: "count", filter: { status: "Completed" } },
          { id: "chart_tasks_status", type: "chart", chartType: "bar", label: "Tasks by Status", collection: "tasks", groupBy: "status" },
          { id: "chart_tasks_priority", type: "chart", chartType: "pie", label: "Tasks by Priority", collection: "tasks", groupBy: "priority" }
        ]
      },
      {
        id: "tasks_view",
        label: "Task Board",
        type: "table",
        collection: "tasks",
        features: { csvImport: true, search: true, filter: true, export: true }
      },
      {
        id: "activity_view",
        label: "Audit Trail",
        type: "table",
        collection: "activity_logs",
        features: { csvImport: false, search: true, filter: false, export: false }
      }
    ],
    workflows: [
      {
        id: "notify_critical_task",
        trigger: { collection: "tasks", event: "create" },
        conditions: [{ field: "priority", operator: "equals", value: "Critical" }],
        actions: [{ type: "notification", message: "Critical Task Created: {{title}}!" }]
      },
      {
        id: "log_task_creation",
        trigger: { collection: "tasks", event: "create" },
        conditions: [],
        actions: [{
          type: "create_record",
          collection: "activity_logs",
          data: { action: "TASK_CREATED", details: "Task '{{title}}' was created.", timestamp: "{{current_time}}" }
        }]
      },
      {
        id: "log_task_completion",
        trigger: { collection: "tasks", event: "update" },
        conditions: [{ field: "status", operator: "equals", value: "Completed" }],
        actions: [
          { type: "create_record", collection: "activity_logs", data: { action: "TASK_COMPLETED", details: "Task '{{title}}' was completed.", timestamp: "{{current_time}}" } },
          { type: "notification", message: "Task Completed: {{title}}" }
        ]
      }
    ],
    i18n: {
      fr: {
        "Executive Dashboard": "Tableau de Bord",
        "Task Board": "Tableau des Tâches",
        "Audit Trail": "Piste d'Audit",
        "Project Tasks": "Tâches du Projet",
        "System Activity": "Activité du Système",
        "Total Tasks": "Total des Tâches",
        "Tasks To Do": "Tâches à Faire",
        "In Progress": "En Cours",
        "Completed": "Terminé"
      },
      es: {
        "Executive Dashboard": "Panel de Control",
        "Task Board": "Tablero de Tareas",
        "Audit Trail": "Historial de Auditoría",
        "Project Tasks": "Tareas del Proyecto",
        "System Activity": "Actividad del Sistema",
        "Total Tasks": "Tareas Totales",
        "Tasks To Do": "Tareas Pendientes",
        "In Progress": "En Progreso",
        "Completed": "Completado"
      }
    }
  },
  crm: {
    appName: "Nova CRM Portal",
    theme: { primary: "#ec4899", background: "dark", logoText: "CRM" }, // Pink
    auth: {
      enabled: true,
      roles: ["Admin", "Sales"],
      permissions: {
        "leads": {
          "Admin": ["create", "read", "update", "delete"],
          "Sales": ["create", "read", "update"]
        }
      }
    },
    collections: [
      {
        name: "leads",
        label: "Sales Leads",
        fields: [
          { name: "fullName", type: "text", required: true },
          { name: "company", type: "text", default: "Individual" },
          { name: "value", type: "number", default: 1000 },
          { name: "stage", type: "select", options: ["Prospecting", "Proposal", "Negotiation", "Won", "Lost"], default: "Prospecting" },
          { name: "contactEmail", type: "text", required: true }
        ]
      }
    ],
    views: [
      {
        id: "crm_dashboard",
        label: "Sales Dashboard",
        type: "dashboard",
        widgets: [
          { id: "lead_count", type: "stat", label: "Active Leads", collection: "leads", operation: "count" },
          { id: "won_leads", type: "stat", label: "Leads Won", collection: "leads", operation: "count", filter: { stage: "Won" } },
          { id: "lead_stage_chart", type: "chart", chartType: "bar", label: "Leads by Stage", collection: "leads", groupBy: "stage" }
        ]
      },
      {
        id: "leads_table",
        label: "Deals Tracker",
        type: "table",
        collection: "leads",
        features: { csvImport: true, search: true, filter: true, export: true }
      }
    ],
    workflows: [
      {
        id: "notify_won_lead",
        trigger: { collection: "leads", event: "update" },
        conditions: [{ field: "stage", operator: "changed_to", value: "Won" }],
        actions: [
          { type: "notification", message: "Deal Closed-Won! 🎉 {{fullName}} from {{company}} (${{value}})" }
        ]
      }
    ],
    i18n: {
      fr: {
        "Sales Dashboard": "Tableau Commercial",
        "Deals Tracker": "Suivi des Opportunités",
        "Active Leads": "Pistes Actives",
        "Leads Won": "Pistes Gagnées"
      }
    }
  }
};

export default function BuilderPanel({ currentConfig, onConfigSync, triggerToast }) {
  const [jsonText, setJsonText] = useState('');
  const [selectedPreset, setSelectedPreset] = useState('tasks');
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    if (currentConfig) {
      setJsonText(JSON.stringify(currentConfig, null, 2));
    }
  }, [currentConfig]);

  // Fetch warnings and logs from the backend on mount and sync
  const fetchLogs = async () => {
    try {
      const res = await fetch('/api/logs');
      if (res.ok) {
        const data = await res.json();
        setLogs(data.logs || []);
      }
    } catch (err) {
      console.error('Failed to fetch logs:', err);
    }
  };

  useEffect(() => {
    fetchLogs();
    const interval = setInterval(fetchLogs, 4000);
    return () => clearInterval(interval);
  }, []);

  const handlePresetChange = (e) => {
    const val = e.target.value;
    setSelectedPreset(val);
    if (presets[val]) {
      setJsonText(JSON.stringify(presets[val], null, 2));
    }
  };

  const handleSync = async () => {
    try {
      let parsed = null;
      try {
        parsed = JSON.parse(jsonText);
      } catch (e) {
        triggerToast('Invalid JSON syntax. Please verify commas and braces.', 'error');
        return;
      }

      const res = await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: parsed })
      });

      if (res.ok) {
        const data = await res.json();
        onConfigSync(data.config);
        fetchLogs();
        if (data.warnings && data.warnings.length > 0) {
          triggerToast(`Synced with ${data.warnings.length} schema warnings. Check logs.`, 'warning');
        } else {
          triggerToast('Configuration synced and database schema updated successfully!', 'success');
        }
      } else {
        const err = await res.json();
        triggerToast(err.error || 'Failed to sync config', 'error');
      }
    } catch (err) {
      triggerToast('Server connection failed.', 'error');
    }
  };

  const handleClearLogs = async () => {
    try {
      await fetch('/api/logs/clear', { method: 'POST' });
      setLogs([]);
      triggerToast('Logs cleared.', 'success');
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="builder-panel">
      <div className="panel-header">
        <h2 className="panel-title">
          <span>🛠️</span> Visual App Builder
        </h2>
        <span className="badge">Config Console</span>
      </div>

      <div className="editor-controls">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Template:</span>
          <select className="select-preset" value={selectedPreset} onChange={handlePresetChange}>
            <option value="tasks">Project Tasks & Audit Log</option>
            <option value="crm">CRM & Lead Tracking</option>
          </select>
        </div>
        <button className="btn-primary" onClick={handleSync}>
          <span>⚡</span> Sync Schema
        </button>
      </div>

      <div className="editor-workspace">
        <textarea
          className="json-textarea"
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          spellCheck="false"
          placeholder="Paste JSON app metadata here..."
        />
      </div>

      <div className="logs-container">
        <div className="logs-header">
          <span>⚠️ Warning logs & schema deviations</span>
          <button className="btn-secondary" style={{ padding: '2px 8px', fontSize: '0.7rem' }} onClick={handleClearLogs}>
            Clear
          </button>
        </div>
        <div className="logs-list">
          {logs.length === 0 ? (
            <div style={{ color: 'var(--text-disabled)', textAlign: 'center', paddingTop: '20px' }}>
              No warnings. System running normally.
            </div>
          ) : (
            logs.map((log, i) => (
              <div key={i} className="log-item">
                <span className="log-time">{log.timestamp.split('T')[1].substr(0, 8)}</span>
                <span className={`log-tag ${log.type}`}>{log.type}</span>
                <span className="log-msg">
                  {log.message} {log.details && <span className="log-details">({log.details})</span>}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
