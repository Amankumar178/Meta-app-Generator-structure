import React, { useState, useEffect, useRef } from 'react';

export default function NotificationCenter({ triggerToast }) {
  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);
  const prevNotificationsRef = useRef([]);

  const fetchNotifications = async (isFirstLoad = false) => {
    try {
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const list = await res.json();
        setNotifications(list);

        // Toast trigger logic: check if there are new unread notifications that were not in prevNotifications
        if (!isFirstLoad) {
          const previousIds = prevNotificationsRef.current.map(n => n.id);
          const newUnread = list.filter(n => n.read === 0 && !previousIds.includes(n.id));
          
          newUnread.forEach((notif) => {
            triggerToast(notif.message, 'info');
          });
        }
        
        prevNotificationsRef.current = list;
      }
    } catch (err) {
      console.error('Failed to fetch notifications:', err);
    }
  };

  useEffect(() => {
    // Initial fetch
    fetchNotifications(true);

    // Poll every 3 seconds
    const interval = setInterval(() => fetchNotifications(false), 3000);

    // Close dropdown on click outside
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      clearInterval(interval);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const unreadCount = notifications.filter(n => n.read === 0).length;

  const handleToggle = () => {
    setIsOpen(!isOpen);
  };

  const handleMarkAsRead = async (id, e) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/notifications/${id}/read`, { method: 'POST' });
      if (res.ok) {
        setNotifications(notifications.map(n => n.id === id ? { ...n, read: 1 } : n));
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleClearAll = async () => {
    try {
      const res = await fetch('/api/notifications/clear', { method: 'POST' });
      if (res.ok) {
        setNotifications([]);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const formatTime = (isoString) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  };

  return (
    <div className="notification-bell-container" ref={dropdownRef}>
      <button className="btn-icon" onClick={handleToggle} style={{ position: 'relative', fontSize: '1.2rem' }}>
        🔔
        {unreadCount > 0 && <span className="bell-badge">{unreadCount}</span>}
      </button>

      {isOpen && (
        <div className="notification-dropdown">
          <div className="notification-dropdown-header">
            <span>Inbox</span>
            {notifications.length > 0 && (
              <button 
                onClick={handleClearAll} 
                style={{ background: 'transparent', border: 'none', color: 'var(--text-disabled)', cursor: 'pointer', fontSize: '0.75rem' }}
              >
                Clear all
              </button>
            )}
          </div>
          <div className="notification-dropdown-body">
            {notifications.length === 0 ? (
              <div style={{ padding: '24px', textAlign: 'center', color: 'var(--text-disabled)', fontSize: '0.8rem' }}>
                No notifications yet.
              </div>
            ) : (
              notifications.map((notif) => (
                <div 
                  key={notif.id} 
                  className={`notification-dropdown-item ${notif.read === 0 ? 'unread' : ''}`}
                  onClick={(e) => notif.read === 0 && handleMarkAsRead(notif.id, e)}
                >
                  <div className="notification-item-text">{notif.message}</div>
                  <div className="notification-item-time">
                    {formatTime(notif.createdAt)}
                    {notif.read === 0 && (
                      <span style={{ color: 'var(--primary)', marginLeft: '8px', fontWeight: 'bold' }}>● Mark read</span>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
