// frontend/src/components/shared/NotificationBell.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';

import { useNavigate } from 'react-router-dom';

import {
    getMyNotifications,
    getUnreadNotificationCount,
    markNotificationAsRead,
    markAllNotificationsAsRead,
    deleteNotification,
    deleteReadNotifications,
    getNotificationId,
    getNotificationTitle,
    getNotificationMessage,
    getNotificationLink,
    getNotificationIcon,
    formatNotificationTime,
    isNotificationRead
} from '../../services/notificationService';

// ======================================================
// Configuration
// ======================================================

const POLL_INTERVAL_MS = 30000;
const LIST_LIMIT = 30;

// ======================================================
// Component
// ======================================================

const NotificationBell = ({ user = null }) => {
    const navigate = useNavigate();

    const containerRef = useRef(null);

    const [open, setOpen] = useState(false);
    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [loading, setLoading] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    // Changes when a different account signs in on the same tab.
    const accountKey =
        user?._id ||
        user?.mongoId ||
        user?.uid ||
        user?.id ||
        user?.email ||
        '';

    /* =====================================================
       Load
    ===================================================== */

    const loadNotifications = useCallback(
        async (showLoader = false) => {
            if (!accountKey) {
                return;
            }

            try {
                if (showLoader) {
                    setLoading(true);
                }

                const [list, count] = await Promise.all([
                    getMyNotifications({ limit: LIST_LIMIT }),
                    getUnreadNotificationCount()
                ]);

                setNotifications(list);
                setUnreadCount(count);
                setError('');
            } catch (err) {
                console.error('❌ Load notifications error:', err);

                setError('تعذر تحميل الإشعارات.');
            } finally {
                if (showLoader) {
                    setLoading(false);
                }
            }
        },
        [accountKey]
    );

    /* =====================================================
       Reset on account change + initial load + polling
    ===================================================== */

    useEffect(() => {
        setNotifications([]);
        setUnreadCount(0);
        setError('');
        setOpen(false);

        if (!accountKey) {
            return undefined;
        }

        loadNotifications(true);

        const timer = window.setInterval(() => {
            if (document.visibilityState === 'visible') {
                loadNotifications(false);
            }
        }, POLL_INTERVAL_MS);

        return () => {
            window.clearInterval(timer);
        };
    }, [accountKey, loadNotifications]);

    /* =====================================================
       Close on outside click / Escape
    ===================================================== */

    useEffect(() => {
        if (!open) {
            return undefined;
        }

        const handlePointerDown = (event) => {
            if (
                containerRef.current &&
                !containerRef.current.contains(event.target)
            ) {
                setOpen(false);
            }
        };

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setOpen(false);
            }
        };

        document.addEventListener('mousedown', handlePointerDown);
        document.addEventListener('touchstart', handlePointerDown);
        document.addEventListener('keydown', handleKeyDown);

        return () => {
            document.removeEventListener('mousedown', handlePointerDown);
            document.removeEventListener('touchstart', handlePointerDown);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, [open]);

    /* =====================================================
       Actions
    ===================================================== */

    const toggleOpen = () => {
        const next = !open;

        setOpen(next);

        if (next) {
            loadNotifications(false);
        }
    };

    const handleOpenNotification = async (notification) => {
        const id = getNotificationId(notification);
        const link = getNotificationLink(notification);

        if (id && !isNotificationRead(notification)) {
            setNotifications((previous) =>
                previous.map((item) =>
                    getNotificationId(item) === id
                        ? { ...item, isRead: true }
                        : item
                )
            );

            setUnreadCount((previous) => Math.max(0, previous - 1));

            try {
                await markNotificationAsRead(id);
            } catch (err) {
                console.error('❌ Mark notification read error:', err);

                loadNotifications(false);
            }
        }

        if (typeof link === 'string' && link.startsWith('/')) {
            setOpen(false);
            navigate(link);
        }
    };

    const handleMarkAllRead = async () => {
        if (busy || unreadCount === 0) {
            return;
        }

        try {
            setBusy(true);

            await markAllNotificationsAsRead();

            setNotifications((previous) =>
                previous.map((item) => ({
                    ...item,
                    isRead: true
                }))
            );

            setUnreadCount(0);
        } catch (err) {
            console.error('❌ Mark all read error:', err);

            setError('تعذر تحديث الإشعارات.');
        } finally {
            setBusy(false);
        }
    };

    const handleDelete = async (event, notification) => {
        event.stopPropagation();

        const id = getNotificationId(notification);

        if (!id || busy) {
            return;
        }

        const wasUnread = !isNotificationRead(notification);

        setNotifications((previous) =>
            previous.filter((item) => getNotificationId(item) !== id)
        );

        if (wasUnread) {
            setUnreadCount((previous) => Math.max(0, previous - 1));
        }

        try {
            await deleteNotification(id);
        } catch (err) {
            console.error('❌ Delete notification error:', err);

            setError('تعذر حذف الإشعار.');

            loadNotifications(false);
        }
    };

    const handleDeleteRead = async () => {
        if (busy) {
            return;
        }

        try {
            setBusy(true);

            await deleteReadNotifications();

            setNotifications((previous) =>
                previous.filter((item) => !isNotificationRead(item))
            );
        } catch (err) {
            console.error('❌ Delete read notifications error:', err);

            setError('تعذر حذف الإشعارات المقروءة.');
        } finally {
            setBusy(false);
        }
    };

    /* =====================================================
       Derived
    ===================================================== */

    const hasRead = useMemo(
        () => notifications.some((item) => isNotificationRead(item)),
        [notifications]
    );

    const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

    // Nothing to show for signed-out users.
    if (!user) {
        return null;
    }

    /* =====================================================
       Render
    ===================================================== */

    return (
        <div className="ostudio-bell" ref={containerRef}>

            <button
                type="button"
                className="ostudio-bell-button"
                onClick={toggleOpen}
                aria-label="الإشعارات"
                aria-haspopup="true"
                aria-expanded={open}
            >
                <span className="ostudio-bell-icon" aria-hidden="true">
                    🔔
                </span>

                {unreadCount > 0 && (
                    <span className="ostudio-bell-badge">
                        {badgeText}
                    </span>
                )}
            </button>

            {open && (
                <div className="ostudio-bell-panel" role="dialog">

                    <div className="ostudio-bell-header">

                        <strong>
                            الإشعارات
                        </strong>

                        <div className="ostudio-bell-header-actions">

                            <button
                                type="button"
                                onClick={handleMarkAllRead}
                                disabled={busy || unreadCount === 0}
                            >
                                تحديد الكل كمقروء
                            </button>

                            {hasRead && (
                                <button
                                    type="button"
                                    onClick={handleDeleteRead}
                                    disabled={busy}
                                >
                                    حذف المقروء
                                </button>
                            )}

                        </div>

                    </div>

                    {error && (
                        <div className="ostudio-bell-error">
                            {error}
                        </div>
                    )}

                    <div className="ostudio-bell-list">

                        {loading && notifications.length === 0 ? (

                            <div className="ostudio-bell-empty">
                                جاري التحميل...
                            </div>

                        ) : notifications.length === 0 ? (

                            <div className="ostudio-bell-empty">
                                <span aria-hidden="true">🔕</span>
                                لا توجد إشعارات
                            </div>

                        ) : (

                            notifications.map((notification) => {
                                const id = getNotificationId(notification);
                                const read = isNotificationRead(notification);

                                return (
                                    <div
                                        key={id}
                                        role="button"
                                        tabIndex={0}
                                        className={
                                            read
                                                ? 'ostudio-bell-item'
                                                : 'ostudio-bell-item unread'
                                        }
                                        onClick={() =>
                                            handleOpenNotification(notification)
                                        }
                                        onKeyDown={(event) => {
                                            if (
                                                event.key === 'Enter' ||
                                                event.key === ' '
                                            ) {
                                                event.preventDefault();

                                                handleOpenNotification(
                                                    notification
                                                );
                                            }
                                        }}
                                    >

                                        <span
                                            className="ostudio-bell-item-icon"
                                            aria-hidden="true"
                                        >
                                            {getNotificationIcon(notification)}
                                        </span>

                                        <div className="ostudio-bell-item-body">

                                            <strong>
                                                {getNotificationTitle(
                                                    notification
                                                )}
                                            </strong>

                                            <p>
                                                {getNotificationMessage(
                                                    notification
                                                )}
                                            </p>

                                            <small>
                                                {formatNotificationTime(
                                                    notification.createdAt
                                                )}
                                            </small>

                                        </div>

                                        {!read && (
                                            <span
                                                className="ostudio-bell-dot"
                                                aria-label="غير مقروء"
                                            />
                                        )}

                                        <button
                                            type="button"
                                            className="ostudio-bell-delete"
                                            onClick={(event) =>
                                                handleDelete(event, notification)
                                            }
                                            aria-label="حذف الإشعار"
                                        >
                                            ×
                                        </button>

                                    </div>
                                );
                            })

                        )}

                    </div>

                </div>
            )}

            <style>{`
                .ostudio-bell {
                    position: relative;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    direction: rtl;
                }

                .ostudio-bell-button {
                    position: relative;
                    width: 42px;
                    height: 42px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border: 1px solid #e5e7eb;
                    border-radius: 10px;
                    background: #ffffff;
                    cursor: pointer;
                    transition: background 0.2s ease;
                }

                .ostudio-bell-button:hover {
                    background: #f9fafb;
                }

                .ostudio-bell-icon {
                    font-size: 18px;
                    line-height: 1;
                }

                .ostudio-bell-badge {
                    position: absolute;
                    top: -6px;
                    left: -6px;
                    min-width: 19px;
                    height: 19px;
                    padding: 0 5px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 999px;
                    background: #dc2626;
                    color: #ffffff;
                    font-size: 10px;
                    font-weight: 800;
                    line-height: 1;
                    border: 2px solid #ffffff;
                    box-sizing: content-box;
                }

                .ostudio-bell-panel {
                    position: absolute;
                    top: calc(100% + 10px);
                    right: 0;
                    width: min(380px, 92vw);
                    max-height: 70vh;
                    display: flex;
                    flex-direction: column;
                    overflow: hidden;
                    border: 1px solid #e5e7eb;
                    border-radius: 14px;
                    background: #ffffff;
                    box-shadow: 0 20px 50px rgba(15, 23, 42, 0.18);
                    z-index: 2000;
                    text-align: right;
                }

                .ostudio-bell-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    padding: 13px 15px;
                    border-bottom: 1px solid #f1f5f9;
                }

                .ostudio-bell-header strong {
                    color: #111827;
                    font-size: 14px;
                    font-weight: 800;
                }

                .ostudio-bell-header-actions {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    flex-wrap: wrap;
                }

                .ostudio-bell-header-actions button {
                    border: none;
                    background: transparent;
                    color: #475569;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 700;
                    cursor: pointer;
                    padding: 0;
                }

                .ostudio-bell-header-actions button:hover:not(:disabled) {
                    color: #111827;
                    text-decoration: underline;
                }

                .ostudio-bell-header-actions button:disabled {
                    opacity: 0.45;
                    cursor: not-allowed;
                }

                .ostudio-bell-error {
                    padding: 9px 15px;
                    background: #fef2f2;
                    color: #991b1b;
                    font-size: 11px;
                }

                .ostudio-bell-list {
                    overflow-y: auto;
                    flex: 1;
                }

                .ostudio-bell-empty {
                    padding: 38px 15px;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 8px;
                    color: #94a3b8;
                    font-size: 12px;
                    text-align: center;
                }

                .ostudio-bell-empty span {
                    font-size: 26px;
                }

                .ostudio-bell-item {
                    position: relative;
                    display: flex;
                    align-items: flex-start;
                    gap: 10px;
                    padding: 12px 15px;
                    border-bottom: 1px solid #f1f5f9;
                    cursor: pointer;
                    outline: none;
                    transition: background 0.15s ease;
                }

                .ostudio-bell-item:hover,
                .ostudio-bell-item:focus-visible {
                    background: #f8fafc;
                }

                .ostudio-bell-item.unread {
                    background: #f0f7ff;
                }

                .ostudio-bell-item.unread:hover {
                    background: #e6f1ff;
                }

                .ostudio-bell-item-icon {
                    width: 34px;
                    height: 34px;
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 9px;
                    background: #f1f5f9;
                    font-size: 16px;
                }

                .ostudio-bell-item-body {
                    flex: 1;
                    min-width: 0;
                }

                .ostudio-bell-item-body strong {
                    display: block;
                    margin-bottom: 3px;
                    color: #111827;
                    font-size: 12px;
                    font-weight: 800;
                }

                .ostudio-bell-item-body p {
                    margin: 0 0 4px;
                    color: #475569;
                    font-size: 11px;
                    line-height: 1.6;
                    display: -webkit-box;
                    -webkit-line-clamp: 3;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                    overflow-wrap: anywhere;
                }

                .ostudio-bell-item-body small {
                    color: #94a3b8;
                    font-size: 10px;
                }

                .ostudio-bell-dot {
                    width: 8px;
                    height: 8px;
                    margin-top: 6px;
                    flex-shrink: 0;
                    border-radius: 50%;
                    background: #2563eb;
                }

                .ostudio-bell-delete {
                    flex-shrink: 0;
                    width: 22px;
                    height: 22px;
                    border: none;
                    border-radius: 6px;
                    background: transparent;
                    color: #94a3b8;
                    font-size: 16px;
                    line-height: 1;
                    cursor: pointer;
                }

                .ostudio-bell-delete:hover {
                    background: #fee2e2;
                    color: #b91c1c;
                }

                @media (max-width: 700px) {
                    .ostudio-bell-button {
                        width: 38px;
                        height: 38px;
                    }

                    .ostudio-bell-panel {
                        position: fixed;
                        top: 70px;
                        right: 8px;
                        left: 8px;
                        width: auto;
                    }
                }
            `}</style>

        </div>
    );
};

export default NotificationBell;
