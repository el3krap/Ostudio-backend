import { auth, db } from '../firebase';

import { onAuthStateChanged } from 'firebase/auth';

import {
    collection,
    doc,
    getDoc,
    getDocs,
    query,
    where,
    updateDoc,
    deleteDoc,
    serverTimestamp
} from 'firebase/firestore';


// ======================================================
// Configuration
// ======================================================

const VALID_ROLES = [
    'admin',
    'manager',
    'account_manager',
    'coordinator',
    'designer'
];

const PUBLIC_ROLES = [
    'manager',
    'account_manager',
    'coordinator',
    'designer'
];

const ACTIVE_STATUSES = ['active', 'approved'];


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

async function requireSignedInUser() {
    const user = auth.currentUser || await waitForFirebaseAuthReady();

    if (!user) {
        throw new Error(
            'يجب تسجيل الدخول أولاً. سجّل الدخول ثم أعد المحاولة.'
        );
    }

    return user;
}


// ======================================================
// Admin Authorization
// ======================================================

async function requireAdmin() {
    const firebaseUser = await requireSignedInUser();

    const snapshot = await getDoc(
        doc(db, 'users', firebaseUser.uid)
    );

    if (!snapshot.exists()) {
        throw new Error('ملف المستخدم غير موجود في Firestore.');
    }

    const user = snapshot.data();

    if (
        user.role !== 'admin' ||
        !ACTIVE_STATUSES.includes(user.status)
    ) {
        throw new Error('هذه العملية متاحة للأدمن فقط.');
    }

    return {
        ...user,
        uid: firebaseUser.uid,
        id: firebaseUser.uid,
        _id: firebaseUser.uid
    };
}


// ======================================================
// Backend API Helper (MongoDB)
// ======================================================

function getApiBaseUrl() {
    return String(
        import.meta.env.VITE_API_URL || 'http://localhost:8080/api'
    ).replace(/\/+$/, '');
}

async function backendRequest(endpoint, options = {}) {
    const firebaseUser = await requireSignedInUser();
    const token = await firebaseUser.getIdToken();

    const response = await fetch(
        `${getApiBaseUrl()}${endpoint}`,
        {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
                ...(options.headers || {})
            }
        }
    );

    let result = null;

    try {
        result = await response.json();
    } catch {
        // Keep a useful HTTP error if the server did not return JSON.
    }

    if (!response.ok || result?.success === false) {
        const error = new Error(
            result?.message ||
            result?.error ||
            `فشل الطلب (HTTP ${response.status}).`
        );

        // مهم للصفحات: الـ status والبيانات الإضافية (زي linkedProjects)
        error.status = response.status;
        error.data = result;

        throw error;
    }

    return result;
}


// ======================================================
// General Helpers
// ======================================================

function normalizeDocument(snapshot) {
    return {
        id: snapshot.id,
        _id: snapshot.id,
        ...snapshot.data()
    };
}

function normalizeProject(project) {
    if (!project) {
        return null;
    }

    const id = project._id || project.id;

    return {
        ...project,
        id,
        _id: id
    };
}

function validateId(id, label = 'المستند') {
    if (!id || typeof id !== 'string') {
        throw new Error(`معرّف ${label} غير صالح.`);
    }

    return id;
}

function validateRole(role) {
    if (!VALID_ROLES.includes(role)) {
        throw new Error('نوع الحساب غير صالح.');
    }

    return role;
}

function validatePublicRole(role) {
    if (!PUBLIC_ROLES.includes(role)) {
        throw new Error('لا يمكن طلب هذا الدور من التسجيل العام.');
    }

    return role;
}

function validatePatch(data, forbiddenFields = []) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('البيانات المرسلة غير صالحة.');
    }

    for (const field of forbiddenFields) {
        if (Object.prototype.hasOwnProperty.call(data, field)) {
            throw new Error(
                `لا يمكن تعديل الحقل ${field} بهذه الطريقة.`
            );
        }
    }

    return data;
}


// ======================================================
// Generic Firestore Operations (Users / Signup Requests)
// ======================================================

async function getCollectionDocuments(collectionName) {
    await requireAdmin();

    const snapshot = await getDocs(
        collection(db, collectionName)
    );

    return snapshot.docs.map(normalizeDocument);
}

async function getOneDocument(collectionName, id, label) {
    await requireAdmin();

    const validId = validateId(id, label);

    const snapshot = await getDoc(
        doc(db, collectionName, validId)
    );

    if (!snapshot.exists()) {
        throw new Error(`${label} غير موجود.`);
    }

    return normalizeDocument(snapshot);
}

async function updateOneDocument(
    collectionName,
    id,
    data,
    label,
    forbiddenFields = []
) {
    await requireAdmin();

    const validId = validateId(id, label);
    const patch = validatePatch(data, forbiddenFields);

    const reference = doc(db, collectionName, validId);
    const snapshot = await getDoc(reference);

    if (!snapshot.exists()) {
        throw new Error(`${label} غير موجود.`);
    }

    await updateDoc(reference, {
        ...patch,
        updatedAt: serverTimestamp()
    });

    const updated = await getDoc(reference);

    return normalizeDocument(updated);
}

async function deleteOneDocument(collectionName, id, label) {
    await requireAdmin();

    const validId = validateId(id, label);
    const reference = doc(db, collectionName, validId);
    const snapshot = await getDoc(reference);

    if (!snapshot.exists()) {
        throw new Error(`${label} غير موجود.`);
    }

    await deleteDoc(reference);

    return {
        success: true,
        id: validId
    };
}


// ======================================================
// Users
// Collection: users
// ======================================================

async function getAllUsers() {
    return getCollectionDocuments('users');
}

async function getUsers() {
    return getAllUsers();
}

async function getUsersByRole(role) {
    await requireAdmin();

    const validRole = validateRole(role);

    const snapshot = await getDocs(
        query(
            collection(db, 'users'),
            where('role', '==', validRole)
        )
    );

    return snapshot.docs.map(normalizeDocument);
}

async function getPendingUsers() {
    await requireAdmin();

    const snapshot = await getDocs(
        query(
            collection(db, 'signupRequests'),
            where('status', '==', 'pending')
        )
    );

    return snapshot.docs.map(normalizeDocument);
}

async function getUser(userId) {
    return getOneDocument('users', userId, 'المستخدم');
}


// ======================================================
// Signup Requests
// ======================================================

async function approveUser(userId, role = null) {
    // Approval is performed by the trusted Express backend.
    await requireAdmin();

    const validId = validateId(userId, 'المستخدم');

    const result = await backendRequest(
        `/admin/users/${encodeURIComponent(validId)}/approve`,
        {
            method: 'PUT',
            body: JSON.stringify({ role: role || undefined })
        }
    );

    return result?.user || result?.data || result;
}

async function rejectUser(userId) {
    const admin = await requireAdmin();

    const validId = validateId(userId, 'المستخدم');
    const requestRef = doc(db, 'signupRequests', validId);
    const snapshot = await getDoc(requestRef);

    if (!snapshot.exists()) {
        throw new Error('طلب التسجيل غير موجود.');
    }

    if (snapshot.data().status !== 'pending') {
        throw new Error('طلب التسجيل ليس في حالة انتظار.');
    }

    await updateDoc(requestRef, {
        status: 'rejected',
        reviewedAt: serverTimestamp(),
        reviewedBy: admin.uid
    });

    return {
        success: true,
        id: validId,
        status: 'rejected'
    };
}


// ======================================================
// User Profile Management
// ======================================================

async function updateUser(userId, userData = {}) {
    return updateOneDocument(
        'users',
        userId,
        userData,
        'المستخدم',
        ['uid', 'firebaseUid', 'role', 'status', 'password']
    );
}

async function changeUserRole(userId, role) {
    const admin = await requireAdmin();

    const validId = validateId(userId, 'المستخدم');
    const validRole = validateRole(role);

    if (validId === admin.uid && validRole !== 'admin') {
        throw new Error(
            'لا يمكن تغيير دور حساب الأدمن الحالي بهذه الطريقة.'
        );
    }

    const reference = doc(db, 'users', validId);
    const snapshot = await getDoc(reference);

    if (!snapshot.exists()) {
        throw new Error('المستخدم غير موجود.');
    }

    await updateDoc(reference, {
        role: validRole,
        updatedAt: serverTimestamp()
    });

    return getUser(validId);
}

async function updateUserRole(userId, role) {
    return changeUserRole(userId, role);
}

// التنشيط والتعطيل بيتنفذوا من الباك إند عشان Firestore و MongoDB
// يتحدّثوا مع بعض (قوائم المصممين/المنسقين بتقرأ من MongoDB).

async function activateUser(userId) {
    await requireAdmin();

    const validId = validateId(userId, 'المستخدم');

    const result = await backendRequest(
        `/admin/users/${encodeURIComponent(validId)}/activate`,
        { method: 'PUT' }
    );

    return result?.user || result?.data || result;
}

async function deactivateUser(userId) {
    const admin = await requireAdmin();
    const validId = validateId(userId, 'المستخدم');

    if (admin.uid === validId) {
        throw new Error('لا يمكن تعطيل حساب الأدمن الحالي.');
    }

    const result = await backendRequest(
        `/admin/users/${encodeURIComponent(validId)}/deactivate`,
        { method: 'PUT' }
    );

    return result?.user || result?.data || result;
}

/**
 * حذف نهائي: Firebase Auth + Firestore + MongoDB (من الباك إند).
 * الـ userId هنا هو الـ Firebase UID (أو الـ MongoDB _id، الباك بيقبل الاتنين).
 *
 * لو المستخدم مرتبط بمشاريع الباك بيرجع 409 ومعاها error.data.linkedProjects،
 * وتقدر تعيد الطلب مع { force: true }.
 */
async function deleteUser(userId, { force = false } = {}) {
    const admin = await requireAdmin();
    const validId = validateId(userId, 'المستخدم');

    if (admin.uid === validId) {
        throw new Error('لا يمكن حذف حساب الأدمن الحالي.');
    }

    return backendRequest(
        `/admin/users/${encodeURIComponent(validId)}${force ? '?force=true' : ''}`,
        { method: 'DELETE' }
    );
}


// ======================================================
// Projects
// Source: MongoDB through the Express backend
// ======================================================

async function getAllProjects() {
    await requireAdmin();

    const data = await backendRequest('/admin/projects');

    const projects = Array.isArray(data)
        ? data
        : data?.projects || data?.data || [];

    return projects.map(normalizeProject);
}

async function getProjects() {
    return getAllProjects();
}

async function getProject(projectId) {
    await requireAdmin();

    const validId = validateId(projectId, 'المشروع');

    const data = await backendRequest(
        `/admin/projects/${encodeURIComponent(validId)}`
    );

    return normalizeProject(data?.project || data);
}

async function updateProject(projectId, projectData = {}) {
    await requireAdmin();

    const validId = validateId(projectId, 'المشروع');

    const patch = validatePatch(
        projectData,
        ['createdBy', 'assignedDesigner', 'assignedPresenter']
    );

    const data = await backendRequest(
        `/admin/projects/${encodeURIComponent(validId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(patch)
        }
    );

    return normalizeProject(data?.project || data);
}

async function deleteProject(projectId) {
    await requireAdmin();

    const validId = validateId(projectId, 'المشروع');

    await backendRequest(
        `/admin/projects/${encodeURIComponent(validId)}`,
        {
            method: 'DELETE'
        }
    );

    return {
        success: true,
        id: validId
    };
}


// ======================================================
// Dashboard Statistics
// ======================================================

async function getAdminDashboardData() {
    await requireAdmin();

    const [users, projects] = await Promise.all([
        getAllUsers(),
        getAllProjects()
    ]);

    const completedProjects = projects.filter(
        (project) => project.status === 'completed'
    ).length;

    const inProgressProjects = projects.filter(
        (project) => project.status === 'in-progress'
    ).length;

    return {
        totalUsers: users.length,
        totalProjects: projects.length,
        completedProjects,
        inProgressProjects,

        pendingUsers: users.filter(
            (user) => user.status === 'pending'
        ).length,

        activeUsers: users.filter(
            (user) => ACTIVE_STATUSES.includes(user.status)
        ).length,

        designers: users.filter(
            (user) => user.role === 'designer'
        ).length,

        coordinators: users.filter(
            (user) => user.role === 'coordinator'
        ).length
    };
}

const getDashboardStats = getAdminDashboardData;


// ======================================================
// Exports
// ======================================================

export {
    requireAdmin,

    getAllUsers,
    getUsers,
    getUsersByRole,
    getPendingUsers,
    getUser,

    approveUser,
    rejectUser,
    updateUser,
    changeUserRole,
    updateUserRole,
    activateUser,
    deactivateUser,
    deleteUser,

    getAllProjects,
    getProjects,
    getProject,
    updateProject,
    deleteProject,

    getAdminDashboardData,
    getDashboardStats
};

export default {
    getAllUsers,
    getUsers,
    getUsersByRole,
    getPendingUsers,
    getUser,

    approveUser,
    rejectUser,
    updateUser,
    changeUserRole,
    updateUserRole,
    activateUser,
    deactivateUser,
    deleteUser,

    getAllProjects,
    getProjects,
    getProject,
    updateProject,
    deleteProject,

    getAdminDashboardData,
    getDashboardStats
};