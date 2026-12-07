// frontend/src/services/notificationService.js

import { auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';

// ======================================================
// Configuration
// ======================================================
//
// Notifications live in MongoDB and are served by the
// Express backend (GET /api/notifications ...).
// The backend filters by recipient = authenticated user,
// so every account only receives its own notifications.
// ======================================================

const API_BASE_URL = String(
    import.meta.env.VITE_API_URL || 'http://localhost:8080/api'
).replace(/\/+$/, '');

// ======================================================
// Firebase Authentication Readiness
// ======================================================

let authReadyPromise = null;

function waitForFirebaseAuthReady() {
    if (auth.currentUser) {
        return Promise.resolve(auth.currentUser);
    }

    if (!authReadyPromise) {
        authReadyPromise = new Promise((resolve, reject) => {
            let unsubscribe = () => {};

            unsubscribe = onAuthStateChanged(
                auth,
                (user) => {
                    unsubscribe();
                    resolve(user || null);
                },
                (error) => {
                    unsubscribe();
                    reject(error);
                }
            );
        }).finally(() => {
            authReadyPromise = null;
        });
    }

    return authReadyPromise;
}

async function getCurrentFirebaseUser() {
    const user = auth.currentUser || await waitForFirebaseAuthReady();

    if (!user) {
        throw new Error('المستخدم غير مسجل الدخول.');
    }

    return user;
}

// ======================================================
// API Request
// ======================================================

async function notificationRequest(endpoint, options = {}) {
    const user = await getCurrentFirebaseUser();
    const token = await user.getIdToken();

    const response = await fetch(
        `${API_BASE_URL}${endpoint}`,
        {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                ...(options.headers || {})
            }
        }
    );

    let data = null;

    try {
        data = await response.json();
    } catch {
        data = null;
    }

    if (!response.ok || data?.success === false) {
        const error = new Error(
            data?.message ||
            data?.error ||
            `فشل الطلب (HTTP ${response.status}).`
        );

        error.status = response.status;

        throw error;
    }

    return data;
}

// ======================================================
// Helpers
// ======================================================

function normalizeNotification(notification) {
    if (!notification) {
        return null;
    }

    const id = notification._id || notification.id;

    return {
        ...notification,
        id,
        _id: id
    };
}

function extractNotifications(data) {
    const list = Array.isArray(data)
        ? data
        : data?.notifications || data?.data || [];

    return Array.isArray(list)
        ? list.map(normalizeNotification)
        : [];
}

function getLimit(value) {
    const limit = Number(value);

    if (!Number.isFinite(limit) || limit <= 0) {
        return null;
    }

    return Math.min(Math.floor(limit), 100);
}

function getStoredRole() {
    try {
        const stored = localStorage.getItem('ostudio_user');

        if (!stored) return '';

        return JSON.parse(stored)?.role || '';
    } catch {
        return '';
    }
}

// ======================================================
// Get My Notifications
// ======================================================

export async function getMyNotifications(options = {}) {
    const params = new URLSearchParams();

    if (options.unreadOnly) {
        params.set('unreadOnly', 'true');
    }

    const limit = getLimit(options.limit);

    if (limit) {
        params.set('limit', String(limit));
    }

    if (options.page) {
        params.set('page', String(options.page));
    }

    const queryString = params.toString();

    const data = await notificationRequest(
        `/notifications${queryString ? `?${queryString}` : ''}`
    );

    return extractNotifications(data);
}

// ======================================================
// Get One Notification
// ======================================================

export async function getNotification(notificationId) {
    if (!notificationId) {
        throw new Error('معرف الإشعار غير موجود.');
    }

    const data = await notificationRequest(
        `/notifications/${encodeURIComponent(notificationId)}`
    );

    return normalizeNotification(
        data?.notification || data?.data || data
    );
}

// ======================================================
// Get Unread Notifications
// ======================================================

export async function getUnreadNotifications() {
    const data = await notificationRequest('/notifications/unread');

    return extractNotifications(data);
}

// ======================================================
// Get Unread Count
// ======================================================

export async function getUnreadNotificationCount() {
    const data = await notificationRequest(
        '/notifications/unread-count'
    );

    return Number(data?.unreadCount ?? data?.count ?? 0);
}

// ======================================================
// Mark One Notification As Read
// ======================================================

export async function markNotificationAsRead(notificationId) {
    if (!notificationId) {
        throw new Error('معرف الإشعار غير موجود.');
    }

    const data = await notificationRequest(
        `/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: 'PUT' }
    );

    return normalizeNotification(
        data?.notification || data?.data || data
    );
}

// ======================================================
// Mark All My Notifications As Read
// ======================================================

export async function markAllNotificationsAsRead() {
    const data = await notificationRequest(
        '/notifications/read-all',
        { method: 'PUT' }
    );

    return {
        success: true,
        updatedCount: Number(
            data?.modifiedCount ?? data?.count ?? 0
        )
    };
}

// ======================================================
// Delete One Notification
// ======================================================

export async function deleteNotification(notificationId) {
    if (!notificationId) {
        throw new Error('معرف الإشعار غير موجود.');
    }

    await notificationRequest(
        `/notifications/${encodeURIComponent(notificationId)}`,
        { method: 'DELETE' }
    );

    return {
        success: true,
        id: notificationId
    };
}

// ======================================================
// Delete All Read Notifications
// ======================================================

export async function deleteReadNotifications() {
    const data = await notificationRequest(
        '/notifications/read',
        { method: 'DELETE' }
    );

    return {
        success: true,
        deletedCount: Number(data?.deletedCount ?? 0)
    };
}

// ======================================================
// Notification Helpers
// ======================================================

export function getNotificationId(notification) {
    if (!notification) return '';

    return (
        notification.id ||
        notification._id ||
        notification.notificationId ||
        ''
    );
}

export function getNotificationProjectId(notification) {
    if (!notification) return '';

    if (
        typeof notification.project === 'object' &&
        notification.project !== null
    ) {
        return (
            notification.project.id ||
            notification.project._id ||
            ''
        );
    }

    return (
        notification.projectId ||
        notification.project ||
        ''
    );
}

export function getNotificationSender(notification) {
    if (!notification) return null;

    if (
        typeof notification.sender === 'object' &&
        notification.sender !== null
    ) {
        return notification.sender;
    }

    return notification.senderName
        ? { name: notification.senderName }
        : null;
}

export function getNotificationType(notification) {
    return notification?.type || 'general';
}

// ======================================================
// Notification Title
// ======================================================
//
// يغطي كل الأنواع الموجودة في NOTIFICATION_TYPES
// (backend/models/Notification.js).
// ======================================================

export function getNotificationTitle(notification) {
    if (notification?.title) {
        return notification.title;
    }

    switch (notification?.type) {
        case 'project-created':
            return 'مشروع جديد';

        case 'project-assigned':
            return 'تم تعيين مشروع';

        case 'presentation-assigned':
            return 'تم تعيين Presentation';

        case 'project-updated':
            return 'تم تحديث مشروع';

        case 'project-completed':
            return 'اكتمل المشروع';

        case 'presentation-approved':
            return 'تم اعتماد الـ Presentation';

        case 'account-approved':
            return 'تم قبول الحساب';

        case 'checkpoint-created':
            return 'تمت إضافة Checkpoint';

        case 'checkpoint-file-submitted':
        case 'checkpoint-submitted':
            return 'تم رفع تصميم Checkpoint';

        case 'checkpoint-approved':
            return 'تم اعتماد Checkpoint';

        case 'checkpoint-revision-requested':
        case 'revision-requested':
            return 'مطلوب تعديل Checkpoint';

        case 'checkpoints-completed':
            return 'اكتملت كل الـ Checkpoints';

        case 'render-unlocked':
        case 'rendering-unlocked':
            return 'ابدأ مرحلة الـ Render';

        case 'render-uploaded':
            return 'تم رفع ملف الـ Render';

        case 'presentation-uploaded':
            return 'تم رفع الـ Presentation';

        default:
            return 'إشعار جديد';
    }
}

// ======================================================
// Notification Message
// ======================================================

export function getNotificationMessage(notification) {
    return notification?.message || 'لديك إشعار جديد.';
}

// ======================================================
// Role-Aware Notification Links
// ======================================================

export function getNotificationLink(notification) {
    if (notification?.link) {
        return notification.link;
    }

    const role = getStoredRole();
    const projectId = getNotificationProjectId(notification);

    const projectRoutes = {
        admin: '/admin/projects',
        manager: '/manager/projects',
        account_manager: '/account-manager/projects',
        coordinator: '/coordinator/projects',
        designer: '/designer/projects'
    };

    if (projectId) {
        const baseRoute = projectRoutes[role];

        return baseRoute
            ? `${baseRoute}/${projectId}`
            : '';
    }

    return '';
}

// ======================================================
// Notification Icon
// ======================================================

export function getNotificationIcon(notification) {
    switch (notification?.type) {
        case 'project-created':
            return '📁';

        case 'project-assigned':
            return '🎨';

        case 'presentation-assigned':
            return '🖥️';

        case 'project-updated':
            return '🔄';

        case 'project-completed':
            return '✅';

        case 'presentation-approved':
            return '🏆';

        case 'account-approved':
            return '🎉';

        case 'checkpoint-created':
            return '📋';

        case 'checkpoint-file-submitted':
        case 'checkpoint-submitted':
            return '🖼️';

        case 'checkpoint-approved':
            return '✅';

        case 'checkpoint-revision-requested':
        case 'revision-requested':
            return '✏️';

        case 'checkpoints-completed':
            return '🏁';

        case 'render-unlocked':
        case 'rendering-unlocked':
            return '🎬';

        case 'render-uploaded':
            return '📤';

        case 'presentation-uploaded':
            return '🖥️';

        default:
            return '🔔';
    }
}

// ======================================================
// Notification Time
// ======================================================

export function formatNotificationTime(value) {
    if (!value) return '';

    let date;

    if (typeof value.toDate === 'function') {
        date = value.toDate();
    } else {
        date = new Date(value);
    }

    if (Number.isNaN(date.getTime())) {
        return '';
    }

    const diff = Math.max(0, Date.now() - date.getTime());
    const seconds = Math.floor(diff / 1000);

    if (seconds < 60) {
        return 'منذ لحظات';
    }

    const minutes = Math.floor(seconds / 60);

    if (minutes < 60) {
        return `منذ ${minutes} دقيقة`;
    }

    const hours = Math.floor(minutes / 60);

    if (hours < 24) {
        return `منذ ${hours} ساعة`;
    }

    const days = Math.floor(hours / 24);

    if (days < 7) {
        return `منذ ${days} يوم`;
    }

    return date.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

// ======================================================
// Read Status
// ======================================================

export function isNotificationRead(notification) {
    return Boolean(notification?.isRead);
}

// ======================================================
// Default Export
// ======================================================

const notificationService = {
    getMyNotifications,
    getNotification,
    getUnreadNotifications,
    getUnreadNotificationCount,

    markNotificationAsRead,
    markAllNotificationsAsRead,

    deleteNotification,
    deleteReadNotifications,

    getNotificationId,
    getNotificationProjectId,
    getNotificationSender,

    getNotificationType,
    getNotificationTitle,
    getNotificationMessage,
    getNotificationLink,
    getNotificationIcon,

    formatNotificationTime,
    isNotificationRead
};

export default notificationService;