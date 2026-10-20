import React, { useCallback, useEffect, useRef, useState } from "react";
import { Bell, Check, CheckCheck, RefreshCw, X } from "lucide-react";
import { localDatabaseEnabled } from "../services/localDb";
import { getNotifications, markAllNotificationsRead, markNotificationRead } from "../services/organisations";

function displayTimestamp(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Recently" : date.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export default function NotificationBell({ session, onNavigate }) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [updating, setUpdating] = useState("");
  const containerRef = useRef(null);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setLoading(true);
    setError("");
    try {
      const result = localDatabaseEnabled ? { notifications: [], unreadCount: 0 } : await getNotifications();
      setNotifications(result.notifications || []);
      setUnreadCount(Number(result.unreadCount || 0));
    } catch (loadError) {
      setError(loadError.message || "Could not load notifications.");
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [session?.id]);

  useEffect(() => {
    load();
    const interval = window.setInterval(() => load({ quiet: true }), 60_000);
    return () => window.clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!open) return undefined;
    const closeOnPointer = (event) => {
      if (!containerRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnKey = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", closeOnPointer);
    document.addEventListener("keydown", closeOnKey);
    return () => {
      document.removeEventListener("pointerdown", closeOnPointer);
      document.removeEventListener("keydown", closeOnKey);
    };
  }, [open]);

  const markRead = async (notification) => {
    if (notification.readAt || updating) return;
    setUpdating(notification.id);
    try {
      await markNotificationRead(notification.id);
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item));
      setUnreadCount((current) => Math.max(0, current - 1));
      setError("");
    } catch (updateError) {
      setError(updateError.message || "Could not mark the notification as read.");
    } finally { setUpdating(""); }
  };

  const markAllRead = async () => {
    if (!unreadCount || updating) return;
    setUpdating("all");
    try {
      await markAllNotificationsRead();
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => item.readAt ? item : { ...item, readAt }));
      setUnreadCount(0);
      setError("");
    } catch (updateError) {
      setError(updateError.message || "Could not mark notifications as read.");
    } finally { setUpdating(""); }
  };

  const openLink = async (event, notification) => {
    if (notification.link !== "/admin/organisations" || session?.role !== "PLATFORM_ADMIN") return;
    event.preventDefault();
    await markRead(notification);
    setOpen(false);
    onNavigate?.(notification.link);
  };

  return (
    <div className="notification-bell" ref={containerRef}>
      <button className="lx-icon-btn notification-bell-trigger" type="button" aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ""}`}
        aria-expanded={open} aria-controls="notification-panel" onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) load();
        }}>
        <Bell size={17} />
        {unreadCount > 0 && <span className="notification-count" aria-hidden="true">{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {open && <section className="notification-panel" id="notification-panel" aria-label="Notifications">
        <div className="notification-panel-heading">
          <div><strong>Notifications</strong><small>{unreadCount ? `${unreadCount} unread` : "You're all caught up"}</small></div>
          <div className="notification-panel-actions">
            {unreadCount > 0 && <button type="button" className="lx-icon-btn" aria-label="Mark all notifications as read" title="Mark all as read" disabled={Boolean(updating)} onClick={markAllRead}><CheckCheck size={15} /></button>}
            <button type="button" className="lx-icon-btn" aria-label="Refresh notifications" title="Refresh" disabled={loading} onClick={() => load()}><RefreshCw size={14} /></button>
            <button type="button" className="lx-icon-btn" aria-label="Close notifications" onClick={() => setOpen(false)}><X size={15} /></button>
          </div>
        </div>
        {error && <div className="notification-error" role="alert">{error}</div>}
        {loading ? <div className="notification-state" role="status">Loading notifications…</div>
          : notifications.length === 0 ? <div className="notification-state"><Bell size={18} /><span>No notifications yet.</span></div>
            : <ol className="notification-list">{notifications.map((notification) => {
              const canNavigate = notification.link === "/admin/organisations" && session?.role === "PLATFORM_ADMIN";
              return <li key={notification.id} className={`notification-item ${notification.readAt ? "read" : "unread"}`}>
                <div className="notification-item-content">
                  <span className="notification-unread-dot" aria-hidden="true" />
                  <div>
                    <strong>{notification.title}</strong>
                    {canNavigate
                      ? <a className="notification-message" href={notification.link} onClick={(event) => openLink(event, notification)}>{notification.message}</a>
                      : <p className="notification-message">{notification.message}</p>}
                    <time dateTime={notification.createdAt}>{displayTimestamp(notification.createdAt)}</time>
                  </div>
                </div>
                {!notification.readAt && <button type="button" className="notification-read-button" aria-label={`Mark “${notification.title}” as read`}
                  disabled={Boolean(updating)} onClick={() => markRead(notification)}>{updating === notification.id ? "Saving…" : <><Check size={13} /> Read</>}</button>}
              </li>;
            })}</ol>}
      </section>}
    </div>
  );
}
