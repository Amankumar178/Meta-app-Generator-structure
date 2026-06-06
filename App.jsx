import React, { useState, useEffect } from 'react';
import BuilderPanel from './components/BuilderPanel.jsx';
import TableView from './components/TableView.jsx';
import DashboardView from './components/DashboardView.jsx';
import NotificationCenter from './components/NotificationCenter.jsx';

export default function App() {
  // App Config states
  const [config, setConfig] = useState(null);
  
  // Auth states
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('meta-app-token') || '');
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  
  // UI views states
  const [activeViewId, setActiveViewId] = useState('');
  const [collectionsData, setCollectionsData] = useState({});
  const [toasts, setToasts] = useState([]);
  const [language, setLanguage] = useState('en');

  // --- Toast Manager ---
  const triggerToast = (message, type = 'info') => {
    const id = `toast_${Math.random().toString(36).substr(2, 9)}`;
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  };

  // --- Translation Helper ---
  const translate = (key) => {
    if (!config || !config.i18n || language === 'en') return key;
    const langDict = config.i18n[language];
    if (langDict && langDict[key]) {
      return langDict[key];
    }
    return key;
  };

  // --- Fetch Config and Data ---
  const fetchConfig = async () => {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = await res.json();
        setConfig(data.config);
        
        // Default to first view if not set
        if (data.config && data.config.views && data.config.views.length > 0) {
          setActiveViewId(data.config.views[0].id);
        }
      }
    } catch (err) {
      console.error('Failed to load configuration:', err);
      triggerToast('Server is unreachable. Make sure backend is running.', 'error');
    }
  };

  const fetchCollectionData = async (colName) => {
    if (!colName) return;
    try {
      const res = await fetch(`/api/db/${colName}`, {
        headers: { 'Authorization': token }
      });
      if (res.ok) {
        const rows = await res.json();
        setCollectionsData((prev) => ({ ...prev, [colName]: rows }));
      }
    } catch (err) {
      console.error(`Failed to fetch data for collection ${colName}:`, err);
    }
  };

  const fetchAllData = () => {
    if (!config || !config.collections) return;
    config.collections.forEach((col) => {
      fetchCollectionData(col.name);
    });
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  useEffect(() => {
    if (config) {
      // Decode mock token on refresh to restore sessions
      if (token) {
        const parts = token.split('-');
        if (parts.length === 3) {
          setUser({
            role: parts[1],
            id: parts[2],
            username: parts[1] === 'Admin' ? 'admin' : parts[1] === 'Member' ? 'member' : 'viewer'
          });
        }
      }
      fetchAllData();
    }
  }, [config, token]);

  // --- Authentication Actions ---
  const handleLogin = async (e) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername, password: loginPassword })
      });

      if (res.ok) {
        const data = await res.json();
        setToken(data.token);
        setUser(data.user);
        localStorage.setItem('meta-app-token', data.token);
        triggerToast(`Welcome back, ${data.user.username}!`, 'success');
        setLoginUsername('');
        setLoginPassword('');
      } else {
        const err = await res.json();
        triggerToast(err.error || 'Authentication failed', 'error');
      }
    } catch (err) {
      triggerToast('Login request failed', 'error');
    }
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    localStorage.removeItem('meta-app-token');
    triggerToast('Logged out successfully.', 'success');
  };

  // --- RBAC authorization mapping (checked inside sub-components) ---
  const checkPermission = (role, collection, action) => {
    if (!config || !config.auth || !config.auth.enabled) return true;
    const permissions = config.auth.permissions || {};
    const colPerms = permissions[collection];
    if (!colPerms) {
      // Admins can write, others read
      if (role === 'Admin') return true;
      return action === 'read';
    }
    return colPerms[role]?.includes(action) || false;
  };

  const handleConfigSync = (newConfig) => {
    setConfig(newConfig);
    if (newConfig.views && newConfig.views.length > 0) {
      setActiveViewId(newConfig.views[0].id);
    }
  };

  // --- Render Dynamic View Contents ---
  const renderView = () => {
    if (!config) return null;
    const currentView = config.views?.find((v) => v.id === activeViewId);
    if (!currentView) {
      return (
        <div className="empty-state">
          <h3>View not found or invalid type.</h3>
          <p>Please edit the configuration to set a valid view type.</p>
        </div>
      );
    }

    if (currentView.type === 'dashboard') {
      return (
        <DashboardView
          view={currentView}
          collectionsData={collectionsData}
          fetchCollectionData={fetchCollectionData}
          translate={translate}
        />
      );
    }

    if (currentView.type === 'table') {
      const col = config.collections?.find((c) => c.name === currentView.collection);
      if (!col) {
        return (
          <div className="empty-state">
            <h3>Warning: Schema Missing</h3>
            <p>The collection <strong>"{currentView.collection}"</strong> referenced by this view does not exist.</p>
          </div>
        );
      }

      return (
        <TableView
          view={currentView}
          collection={col}
          data={collectionsData[col.name] || []}
          userRole={user?.role || 'Viewer'}
          checkPermission={checkPermission}
          onDataUpdate={() => fetchCollectionData(col.name)}
          triggerToast={triggerToast}
          translate={translate}
        />
      );
    }

    return (
      <div className="empty-state">
        <h3>Unsupported View Type</h3>
        <p>This view type is not supported by the frontend renderer.</p>
      </div>
    );
  };

  // Determine if login screen should be displayed
  const isAuthRequired = config?.auth?.enabled && !user;

  // Apply custom primary color to theme variables
  const appStyles = config?.theme?.primary ? {
    '--primary': config.theme.primary,
    '--primary-glow': `${config.theme.primary}20` // Adds 20 hex opacity (12.5%)
  } : {};

  return (
    <div className="app-container" style={appStyles}>
      {/* 1. LEFT PANEL: VISUAL JSON BUILDER */}
      <BuilderPanel
        currentConfig={config}
        onConfigSync={handleConfigSync}
        triggerToast={triggerToast}
      />

      {/* 2. RIGHT PANEL: GENERATED RUNTIME PORTAL */}
      <div className="runtime-panel">
        {isAuthRequired ? (
          /* Authentication Form */
          <div className="auth-container">
            <div className="auth-card">
              <div className="auth-header">
                <div className="auth-logo">{config?.theme?.logoText || 'APP'}</div>
                <h2>{config?.appName || 'App Generator'}</h2>
                <p className="auth-subtitle">Metadata-Driven Access Portal</p>
              </div>
              <form onSubmit={handleLogin}>
                <div className="form-group">
                  <label>Username</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="Enter username"
                    value={loginUsername}
                    onChange={(e) => setLoginUsername(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label>Password</label>
                  <input
                    type="password"
                    className="form-control"
                    placeholder="Enter password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="auth-actions">
                  <button type="submit" className="btn-primary" style={{ justifyContent: 'center', width: '100%', padding: '12px' }}>
                    Sign In
                  </button>
                </div>
              </form>
              <div className="auth-presets">
                <p>Quick login credentials:</p>
                <div className="auth-presets-grid">
                  <button className="btn-preset" onClick={() => { setLoginUsername('admin'); setLoginPassword('adminpassword'); }}>
                    Admin
                  </button>
                  <button className="btn-preset" onClick={() => { setLoginUsername('member'); setLoginPassword('memberpassword'); }}>
                    Member
                  </button>
                  <button className="btn-preset" onClick={() => { setLoginUsername('viewer'); setLoginPassword('viewerpassword'); }}>
                    Viewer
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Main Application Portal */
          <div className="runtime-content">
            {/* Main Application Header */}
            <div className="panel-header" style={{ borderBottom: '1px solid var(--border-color)', background: 'rgba(11, 15, 25, 0.75)' }}>
              <h2 className="panel-title">
                <span className="badge" style={{ padding: '4px 10px', fontSize: '0.85rem' }}>
                  {config?.theme?.logoText || 'APP'}
                </span>
                <strong>{config?.appName || 'App Generator'}</strong>
              </h2>

              <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
                {/* Language i18n Selector */}
                {config?.i18n && (
                  <select 
                    className="lang-selector" 
                    value={language} 
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    <option value="en">English (US)</option>
                    {Object.keys(config.i18n).map(langKey => (
                      <option key={langKey} value={langKey}>
                        {langKey === 'fr' ? 'Français' : langKey === 'es' ? 'Español' : langKey.toUpperCase()}
                      </option>
                    ))}
                  </select>
                )}

                {/* Notifications Center Inbox */}
                <NotificationCenter triggerToast={triggerToast} />
              </div>
            </div>

            {/* Core Dynamic Sidebar and Workspace */}
            <div className="runtime-main-layout">
              <div className="runtime-sidebar">
                <div style={{ padding: '20px 0' }}>
                  {config?.views?.map((view) => (
                    <div
                      key={view.id}
                      className={`runtime-nav-link ${activeViewId === view.id ? 'active' : ''}`}
                      onClick={() => setActiveViewId(view.id)}
                    >
                      <span>{view.type === 'dashboard' ? '📊' : '📁'}</span>
                      {translate(view.label)}
                    </div>
                  ))}
                </div>

                {/* Logged in User Profile controls */}
                {user && (
                  <div className="user-profile">
                    <div className="user-info">
                      <span className="username">@{user.username}</span>
                      <span className="user-role">{user.role}</span>
                    </div>
                    <button className="btn-logout" onClick={handleLogout}>
                      Sign out
                    </button>
                  </div>
                )}
              </div>

              {/* Dynamic View Workspace */}
              <div className="app-workspace">
                {renderView()}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Toast popup notifications layer */}
      <div className="toast-container">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            <span>{toast.message}</span>
            <button 
              style={{ background: 'transparent', border: 'none', color: 'white', cursor: 'pointer', fontWeight: 'bold' }}
              onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
            >
              ✕
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
