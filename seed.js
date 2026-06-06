import { dbGet, dbRun, syncSchema } from './db.js';
import crypto from 'crypto';

const defaultAppConfig = {
  appName: "Zenith Task Portal",
  theme: {
    primary: "#8b5cf6", // Violet
    background: "dark",
    logoText: "Z"
  },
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
        { name: "description", type: "text", required: false, default: "No description" },
        { name: "status", type: "select", options: ["Backlog", "Todo", "In Progress", "Completed"], default: "Todo" },
        { name: "priority", type: "select", options: ["Low", "Medium", "High", "Critical"], default: "Medium" },
        { name: "dueDate", type: "date", required: false }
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
      features: {
        csvImport: true,
        search: true,
        filter: true,
        export: true
      }
    },
    {
      id: "activity_view",
      label: "Audit Trail",
      type: "table",
      collection: "activity_logs",
      features: {
        csvImport: false,
        search: true,
        filter: false,
        export: false
      }
    }
  ],
  workflows: [
    {
      id: "notify_critical_task",
      trigger: {
        collection: "tasks",
        event: "create"
      },
      conditions: [
        { field: "priority", operator: "equals", value: "Critical" }
      ],
      actions: [
        { type: "notification", message: "Critical Task Created: {{title}}!" }
      ]
    },
    {
      id: "log_task_creation",
      trigger: {
        collection: "tasks",
        event: "create"
      },
      conditions: [],
      actions: [
        {
          type: "create_record",
          collection: "activity_logs",
          data: {
            action: "TASK_CREATED",
            details: "Task '{{title}}' was created.",
            timestamp: "{{current_time}}"
          }
        }
      ]
    },
    {
      id: "log_task_completion",
      trigger: {
        collection: "tasks",
        event: "update"
      },
      conditions: [
        { field: "status", operator: "equals", value: "Completed" }
      ],
      actions: [
        {
          type: "create_record",
          collection: "activity_logs",
          data: {
            action: "TASK_COMPLETED",
            details: "Task '{{title}}' was completed successfully.",
            timestamp: "{{current_time}}"
          }
        },
        {
          type: "notification",
          message: "Task Completed: {{title}}"
        }
      ]
    }
  ]
};

export async function seedDatabase() {
  try {
    // 1. Check if config already exists
    const existingConfig = await dbGet('SELECT * FROM _config WHERE id = ?', ['active']);
    
    let config = defaultAppConfig;
    if (!existingConfig) {
      console.log('Seeding default app configuration...');
      await dbRun(
        'INSERT INTO _config (id, config_json, updatedAt) VALUES (?, ?, ?)',
        ['active', JSON.stringify(defaultAppConfig), new Date().toISOString()]
      );
    } else {
      console.log('Config table already seeded. Loading existing config.');
      config = JSON.parse(existingConfig.config_json);
    }

    // 2. Sync database schema based on active configuration
    await syncSchema(config);

    // 3. Seed default users if users table is empty
    const userCount = await dbGet('SELECT COUNT(*) as count FROM _users');
    if (userCount.count === 0) {
      console.log('Seeding default users...');
      
      const defaultUsers = [
        { id: '1', username: 'admin', password: 'adminpassword', role: 'Admin' },
        { id: '2', username: 'member', password: 'memberpassword', role: 'Member' },
        { id: '3', username: 'viewer', password: 'viewerpassword', role: 'Viewer' }
      ];

      for (const user of defaultUsers) {
        await dbRun(
          'INSERT INTO _users (id, username, password, role, createdAt) VALUES (?, ?, ?, ?, ?)',
          [user.id, user.username, user.password, user.role, new Date().toISOString()]
        );
      }
      console.log('Default users seeded.');
    }

    // 4. Seed default tasks if empty
    const taskCount = await dbGet('SELECT COUNT(*) as count FROM tasks');
    if (taskCount.count === 0) {
      console.log('Seeding sample tasks...');
      const sampleTasks = [
        { id: 't1', title: 'Initialize production environment', description: 'Configure VPS and reverse proxy', status: 'Completed', priority: 'High', dueDate: '2026-06-10' },
        { id: 't2', title: 'Design user onboarding flow', description: 'Draft user experience wireframes', status: 'In Progress', priority: 'Medium', dueDate: '2026-06-15' },
        { id: 't3', title: 'Fix API memory leaks', description: 'Investigate dynamic routes memory overhead', status: 'Todo', priority: 'Critical', dueDate: '2026-06-08' },
        { id: 't4', title: 'Optimize dynamic table indexer', description: 'Create SQLite indexes automatically on common fields', status: 'Backlog', priority: 'Low', dueDate: '2026-06-25' }
      ];

      for (const t of sampleTasks) {
        await dbRun(
          'INSERT INTO tasks (id, title, description, status, priority, dueDate, _metadata) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [t.id, t.title, t.description, t.status, t.priority, t.dueDate, '{}']
        );
      }
      console.log('Sample tasks seeded.');
    }
  } catch (error) {
    console.error('Error seeding database:', error);
  }
}
