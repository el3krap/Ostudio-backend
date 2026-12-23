// frontend/src/services/accountManagerService.js

import { auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';

/* =========================================================
   API Configuration
========================================================= */

const API_BASE_URL = (
    import.meta.env.VITE_API_URL ||
    'http://localhost:8080/api'
).replace(/\/+$/, '');

const ACCOUNT_MANAGER_BASE = '/account-manager';

/* =========================================================
   Authentication
========================================================= */

async function getAuthenticatedUser() {
    if (typeof auth.authStateReady === 'function') {
        await auth.authStateReady();

        if (auth.currentUser) {
            return auth.currentUser;
        }

        throw new Error('يجب تسجيل الدخول أولاً.');
    }

    if (auth.currentUser) {
        return auth.currentUser;
    }

    return new Promise((resolve, reject) => {
        let unsubscribe = null;

        unsubscribe = onAuthStateChanged(
            auth,
            (user) => {
                if (unsubscribe) unsubscribe();

                if (user) {
                    resolve(user);
                } else {
                    reject(new Error('يجب تسجيل الدخول أولاً.'));
                }
            },
            (error) => {
                if (unsubscribe) unsubscribe();
                reject(error);
            }
        );
    });
}

async function getAuthToken(forceRefresh = false) {
    const currentUser = await getAuthenticatedUser();

    if (!currentUser) {
        throw new Error('المستخدم غير مسجل الدخول.');
    }

    return currentUser.getIdToken(forceRefresh);
}

/* =========================================================
   Backend Request
========================================================= */

async function accountManagerRequest(endpoint, options = {}) {
    if (!endpoint) {
        throw new Error('عنوان الطلب غير محدد.');
    }

    if (!API_BASE_URL) {
        throw new Error('رابط Backend API غير مضبوط.');
    }

    const token = await getAuthToken();

    const headers = {
        Authorization: `Bearer ${token}`,
        ...(options.headers || {})
    };

    const isFormData =
        typeof FormData !== 'undefined' &&
        options.body instanceof FormData;

    if (options.body !== undefined && !isFormData && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }

    const normalizedEndpoint = endpoint.startsWith('/')
        ? endpoint
        : `/${endpoint}`;

    let response;

    try {
        response = await fetch(`${API_BASE_URL}${normalizedEndpoint}`, {
            ...options,
            headers
        });
    } catch (error) {
        console.error('Backend Network Error:', error);

        throw new Error(
            'تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وإعدادات Backend.'
        );
    }

    let data = null;

    try {
        const responseText = await response.text();

        if (responseText) {
            try {
                data = JSON.parse(responseText);
            } catch {
                data = { message: responseText };
            }
        }
    } catch (error) {
        console.error('Backend Response Parsing Error:', error);
    }

    if (!response.ok) {
        const errorMessage =
            data?.message ||
            data?.error ||
            `فشل الطلب (${response.status})`;

        console.error('Backend API Error:', {
            endpoint: normalizedEndpoint,
            status: response.status,
            response: data
        });

        const error = new Error(errorMessage);
        error.status = response.status;
        error.data = data;

        throw error;
    }

    return data;
}

/* =========================================================
   Response Helpers
========================================================= */

function normalizeProjectsResponse(response) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.projects)) return response.projects;
    if (Array.isArray(response?.data?.projects)) return response.data.projects;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.results)) return response.results;

    return [];
}

function normalizeProjectResponse(response) {
    return (
        response?.project ||
        response?.data?.project ||
        response?.data ||
        response
    );
}

/* =========================================================
   Upload Brief (through the Backend)
   POST /api/account-manager/projects/upload-brief
   (multipart/form-data, field name: "file")
========================================================= */

async function uploadBriefFile(file, onProgress = () => {}) {
    if (!file || typeof file !== 'object' || typeof file.name !== 'string') {
        throw new Error('اختار ملف Brief صالح من الجهاز.');
    }

    const token = await getAuthToken();

    const formData = new FormData();
    formData.append('file', file);

    const uploadUrl =
        `${API_BASE_URL}${ACCOUNT_MANAGER_BASE}/projects/upload-brief`;

    // XMLHttpRequest is used so that real upload progress can be reported.
    const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.open('POST', uploadUrl);
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) {
                // Keep 100% for the moment the server confirms the upload.
                onProgress(
                    Math.min(99, Math.round((event.loaded / event.total) * 100))
                );
            }
        };

        xhr.onerror = () => {
            reject(new Error('تعذر الاتصال بالخادم أثناء رفع الملف.'));
        };

        xhr.ontimeout = () => {
            reject(new Error('انتهت مهلة رفع الملف. حاول مرة أخرى.'));
        };

        xhr.onload = () => {
            let data = null;

            try {
                data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
            } catch {
                data = null;
            }

            if (xhr.status >= 200 && xhr.status < 300 && data?.url) {
                resolve(data);
                return;
            }

            const error = new Error(
                data?.message ||
                data?.error ||
                `فشل رفع ملف Brief (HTTP ${xhr.status}).`
            );

            error.status = xhr.status;
            reject(error);
        };

        xhr.send(formData);
    });

    onProgress(100);

    return {
        url: result.url,
        fileName: result.fileName || file.name,
        mimeType: result.mimeType || file.type || 'application/octet-stream',
        size: result.size ?? file.size,
        storagePath: result.storagePath || ''
    };
}

/* نفس اسم الدالة المستخدم في Manager و Coordinator */
async function uploadProjectBrief(file, onProgress = () => {}) {
    const { url, fileName, mimeType, size } =
        await uploadBriefFile(file, onProgress);

    return { url, fileName, mimeType, size };
}

/* Kept for backward compatibility: files are stored by the backend. */
async function deleteUploadedBriefFile() {
    return;
}

/* =========================================================
   Coordinators + Projects
========================================================= */

async function getActiveCoordinators() {
    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/coordinators`
    );

    if (Array.isArray(response?.coordinators)) return response.coordinators;
    if (Array.isArray(response?.data?.coordinators)) {
        return response.data.coordinators;
    }
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response)) return response;

    return [];
}

async function getMyProjects() {
    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects`
    );

    return normalizeProjectsResponse(response);
}

async function getMyProject(projectId) {
    if (!projectId) {
        throw new Error('معرف المشروع غير موجود.');
    }

    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects/${encodeURIComponent(projectId)}`
    );

    return normalizeProjectResponse(response);
}

/* =========================================================
   Create Project
========================================================= */

async function createProject(projectData = {}) {
    const {
        projectName,
        assignedCoordinator,
        coordinatorId,
        brief,
        briefName,
        briefFileUrl,
        briefFileName,
        briefFileMimeType,
        briefFileSize,
        briefStoragePath,
        managerNotes,
        description,
        startDate,
        deadline,
        status
    } = projectData;

    const selectedCoordinator = assignedCoordinator || coordinatorId || '';

    if (!projectName || !String(projectName).trim()) {
        throw new Error('اسم المشروع مطلوب.');
    }

    if (!selectedCoordinator) {
        throw new Error('اختار الـ Coordinator المسؤول عن المشروع.');
    }

    // الـ ID بيتبعت بالاسمين عشان يشتغل مع الـ backend بتاع AM أو المدير
    const payload = {
        projectName: String(projectName).trim(),
        assignedCoordinator: selectedCoordinator,
        coordinatorId: selectedCoordinator,
        brief: brief || briefFileUrl || '',
        briefName: briefName || briefFileName || '',
        briefFileUrl: briefFileUrl || '',
        briefFileName: briefFileName || '',
        briefFileMimeType: briefFileMimeType || '',
        briefFileSize: Number(briefFileSize) || 0,
        briefStoragePath: briefStoragePath || '',
        managerNotes: managerNotes || '',
        description: description || '',
        startDate: startDate || null,
        deadline: deadline || null,
        status: status || 'in-progress'
    };

    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects`,
        {
            method: 'POST',
            body: JSON.stringify(payload)
        }
    );

    return normalizeProjectResponse(response);
}

/* رفع الملف ثم إنشاء المشروع في خطوة واحدة */
async function createProjectWithBrief(projectData = {}) {
    const { briefFile, onProgress, ...rest } = projectData;

    let upload = null;

    if (briefFile) {
        upload = await uploadBriefFile(
            briefFile,
            typeof onProgress === 'function' ? onProgress : () => {}
        );
    }

    return createProject({
        ...rest,
        // نص الـ Brief المكتوب له الأولوية، وإلا يستخدم رابط الملف
        brief: rest.brief || '',
        briefName: upload?.fileName || rest.briefName || '',
        briefFileUrl: upload?.url || '',
        briefFileName: upload?.fileName || '',
        briefFileMimeType: upload?.mimeType || '',
        briefFileSize: upload?.size || 0,
        briefStoragePath: upload?.storagePath || ''
    });
}

/* =========================================================
   Update / Delete / Status
========================================================= */

async function updateMyProject(projectId, projectData = {}) {
    if (!projectId) {
        throw new Error('معرف المشروع غير موجود.');
    }

    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects/${encodeURIComponent(projectId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(projectData)
        }
    );

    return normalizeProjectResponse(response);
}

async function deleteMyProject(projectId) {
    if (!projectId) {
        throw new Error('معرف المشروع غير موجود.');
    }

    return accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects/${encodeURIComponent(projectId)}`,
        { method: 'DELETE' }
    );
}

async function getMyProjectStatus(projectId) {
    const project = await getMyProject(projectId);

    return {
        status: project?.status || 'in-progress',
        isDoneAll: Boolean(project?.isDoneAll),
        isPresentationApproved: Boolean(project?.isPresentationApproved),
        renderStatus: project?.renderStatus || ''
    };
}

/* =========================================================
   Status + Team Assignment
========================================================= */

async function projectAction(projectId, action, body) {
    if (!projectId) {
        throw new Error('معرف المشروع غير موجود.');
    }

    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects/${encodeURIComponent(projectId)}/${action}`,
        { method: 'PUT', body: JSON.stringify(body || {}) }
    );

    return normalizeProjectResponse(response);
}

const updateProjectStatus = (projectId, status) =>
    projectAction(projectId, 'status', { status });

const assignDesigner = (projectId, designerId) =>
    projectAction(projectId, 'assign-designer', { designerId });

const removeDesigner = (projectId) =>
    projectAction(projectId, 'remove-designer');

const assignPresenter = (projectId, designerId) =>
    projectAction(projectId, 'assign-presenter', { designerId });

const removePresenter = (projectId) =>
    projectAction(projectId, 'remove-presenter');

async function getDesigners() {
    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/designers`
    );

    return Array.isArray(response?.designers) ? response.designers : [];
}

/* =========================================================
   Dashboard
========================================================= */

function isCompletedStatus(status) {
    return ['completed', 'complete', 'done'].includes(status);
}

async function getAccountManagerDashboardData() {
    const projects = await getMyProjects();
    const safeProjects = Array.isArray(projects) ? projects : [];
    const completed = safeProjects.filter((p) =>
        isCompletedStatus(p?.status)
    ).length;

    return {
        projects: safeProjects,
        statistics: {
            totalProjects: safeProjects.length,
            completedProjects: completed,
            activeProjects: safeProjects.length - completed,
            projectsWithDeadline: safeProjects.filter((p) =>
                Boolean(p?.deadline)
            ).length
        }
    };
}

/* =========================================================
   Exports
========================================================= */

const accountManagerService = {
    accountManagerRequest,
    uploadBriefFile,
    uploadProjectBrief,
    deleteUploadedBriefFile,
    getActiveCoordinators,
    getMyProjects,
    getMyProject,
    createProject,
    createProjectWithBrief,
    updateMyProject,
    deleteMyProject,
    updateProjectStatus,
    getDesigners,
    assignDesigner,
    removeDesigner,
    assignPresenter,
    removePresenter,
    getMyProjectStatus,
    getAccountManagerDashboardData
};

export {
    accountManagerRequest,
    uploadBriefFile,
    uploadProjectBrief,
    deleteUploadedBriefFile,
    getActiveCoordinators,
    getMyProjects,
    getMyProject,
    createProject,
    createProjectWithBrief,
    updateMyProject,
    deleteMyProject,
    updateProjectStatus,
    getDesigners,
    assignDesigner,
    removeDesigner,
    assignPresenter,
    removePresenter,
    getMyProjectStatus,
    getAccountManagerDashboardData
};

export default accountManagerService;