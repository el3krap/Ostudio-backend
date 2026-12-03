// frontend/src/services/accountManagerService.js

import { auth } from '../firebase';

import {
    onAuthStateChanged
} from 'firebase/auth';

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

/**
 * Get the currently authenticated Firebase user.
 * Waits for Firebase to restore the session first.
 */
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
                if (unsubscribe) {
                    unsubscribe();
                }

                if (user) {
                    resolve(user);
                } else {
                    reject(
                        new Error('يجب تسجيل الدخول أولاً.')
                    );
                }
            },
            (error) => {
                if (unsubscribe) {
                    unsubscribe();
                }

                reject(error);
            }
        );
    });
}

/**
 * Get a Firebase ID Token.
 */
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

/**
 * Unified authenticated API request.
 */
async function accountManagerRequest(
    endpoint,
    options = {}
) {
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

    if (
        options.body !== undefined &&
        !isFormData &&
        !headers['Content-Type']
    ) {
        headers['Content-Type'] = 'application/json';
    }

    const normalizedEndpoint =
        endpoint.startsWith('/')
            ? endpoint
            : `/${endpoint}`;

    let response;

    try {
        response = await fetch(
            `${API_BASE_URL}${normalizedEndpoint}`,
            {
                ...options,
                headers
            }
        );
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
                data = {
                    message: responseText
                };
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

/**
 * Extract projects from different API response formats.
 */
function normalizeProjectsResponse(response) {
    if (Array.isArray(response)) {
        return response;
    }

    if (Array.isArray(response?.projects)) {
        return response.projects;
    }

    if (Array.isArray(response?.data?.projects)) {
        return response.data.projects;
    }

    if (Array.isArray(response?.data)) {
        return response.data;
    }

    if (Array.isArray(response?.results)) {
        return response.results;
    }

    return [];
}

/**
 * Extract a single project from different API response formats.
 */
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

   IMPORTANT:
   The file is NOT uploaded to Firebase Storage from the browser.
   It is sent to the backend, exactly like the Manager page does.
   This avoids Firebase Storage CORS errors and does not require
   the Firebase Blaze plan.

   Required backend route:
   POST /api/account-manager/projects/upload-brief
   (multipart/form-data, field name: "file")
   Response: { url, fileName?, mimeType?, size?, storagePath? }
========================================================= */

/**
 * Upload a project Brief file to the backend.
 *
 * Returns:
 * {
 *   url,
 *   fileName,
 *   mimeType,
 *   size,
 *   storagePath
 * }
 */
async function uploadBriefFile(
    file,
    onProgress = () => {}
) {
    if (
        !file ||
        typeof file !== 'object' ||
        typeof file.name !== 'string'
    ) {
        throw new Error(
            'اختار ملف Brief صالح من الجهاز.'
        );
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
                const percent = Math.min(
                    99,
                    Math.round((event.loaded / event.total) * 100)
                );

                onProgress(percent);
            }
        };

        xhr.onerror = () => {
            reject(
                new Error(
                    'تعذر الاتصال بالخادم أثناء رفع الملف.'
                )
            );
        };

        xhr.ontimeout = () => {
            reject(
                new Error(
                    'انتهت مهلة رفع الملف. حاول مرة أخرى.'
                )
            );
        };

        xhr.onload = () => {
            let data = null;

            try {
                data = xhr.responseText
                    ? JSON.parse(xhr.responseText)
                    : null;
            } catch {
                data = null;
            }

            if (
                xhr.status >= 200 &&
                xhr.status < 300 &&
                data?.url
            ) {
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
        mimeType:
            result.mimeType ||
            file.type ||
            'application/octet-stream',
        size: result.size ?? file.size,
        storagePath: result.storagePath || ''
    };
}

/* =========================================================
   Upload Project Brief (alias)

   نفس اسم الدالة المستخدم في Manager و Coordinator.
   بتستخدم uploadBriefFile (فيها نسبة التقدم) وبترجّع
   { url, fileName, mimeType, size }.
========================================================= */

async function uploadProjectBrief(file, onProgress = () => {}) {
    const result = await uploadBriefFile(file, onProgress);

    return {
        url: result.url,
        fileName: result.fileName,
        mimeType: result.mimeType,
        size: result.size
    };
}

/* =========================================================
   Delete Uploaded Brief File

   Kept for backward compatibility with older page code.
   Files are now stored by the backend, so there is nothing
   to delete from the browser.
========================================================= */

async function deleteUploadedBriefFile() {
    return;
}

/* =========================================================
   Get Active Coordinators
========================================================= */

async function getActiveCoordinators() {
    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/coordinators`
    );

    if (Array.isArray(response?.coordinators)) {
        return response.coordinators;
    }

    if (Array.isArray(response?.data?.coordinators)) {
        return response.data.coordinators;
    }

    if (Array.isArray(response?.data)) {
        return response.data;
    }

    if (Array.isArray(response)) {
        return response;
    }

    return [];
}

/* =========================================================
   Get My Projects
========================================================= */

async function getMyProjects() {
    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects`
    );

    return normalizeProjectsResponse(response);
}

/* =========================================================
   Get One Project
========================================================= */

async function getMyProject(projectId) {
    if (!projectId) {
        throw new Error(
            'معرف المشروع غير موجود.'
        );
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

    const selectedCoordinator =
        assignedCoordinator ||
        coordinatorId ||
        '';

    /* Validation */

    if (
        !projectName ||
        !String(projectName).trim()
    ) {
        throw new Error(
            'اسم المشروع مطلوب.'
        );
    }

    if (!selectedCoordinator) {
        throw new Error(
            'اختار الـ Coordinator المسؤول عن المشروع.'
        );
    }

    /*
      The same value is sent under both names:
      - assignedCoordinator (used by the Account Manager backend)
      - coordinatorId       (used by the Manager backend)
      so the project works with either backend implementation.

      brief / briefName follow the Manager page behavior:
      when a file is uploaded, brief holds the file URL.
    */

    const resolvedBrief =
        brief ||
        briefFileUrl ||
        '';

    const resolvedBriefName =
        briefName ||
        briefFileName ||
        '';

    const payload = {
        projectName: String(projectName).trim(),

        assignedCoordinator: selectedCoordinator,
        coordinatorId: selectedCoordinator,

        brief: resolvedBrief,
        briefName: resolvedBriefName,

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

    console.log(
        'Creating Account Manager Project:',
        {
            projectName: payload.projectName,
            assignedCoordinator: payload.assignedCoordinator,
            hasBriefFile: Boolean(payload.briefFileUrl),
            startDate: payload.startDate,
            deadline: payload.deadline
        }
    );

    const response = await accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects`,
        {
            method: 'POST',
            body: JSON.stringify(payload)
        }
    );

    const project = normalizeProjectResponse(response);

    console.log(
        'Project Created Successfully:',
        project
    );

    return project;
}

/* =========================================================
   Create Project With Brief File (upload + create in one call)

   Usage in the page:

   await createProjectWithBrief({
       projectName,
       assignedCoordinator,
       description,
       startDate,
       deadline,
       managerNotes,
       briefFile,            // File | null
       onProgress            // (percent) => void
   });
========================================================= */

async function createProjectWithBrief(projectData = {}) {
    const {
        briefFile,
        onProgress,
        ...rest
    } = projectData;

    let upload = null;

    if (briefFile) {
        upload = await uploadBriefFile(
            briefFile,
            typeof onProgress === 'function'
                ? onProgress
                : () => {}
        );
    }

    return createProject({
        ...rest,

        // نص الـ Brief المكتوب له الأولوية، وإلا يستخدم createProject رابط الملف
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
   Update My Project
========================================================= */

async function updateMyProject(
    projectId,
    projectData = {}
) {
    if (!projectId) {
        throw new Error(
            'معرف المشروع غير موجود.'
        );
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

/* =========================================================
   Delete My Project
========================================================= */

async function deleteMyProject(projectId) {
    if (!projectId) {
        throw new Error(
            'معرف المشروع غير موجود.'
        );
    }

    return accountManagerRequest(
        `${ACCOUNT_MANAGER_BASE}/projects/${encodeURIComponent(projectId)}`,
        {
            method: 'DELETE'
        }
    );
}

/* =========================================================
   Get Project Status
========================================================= */

async function getMyProjectStatus(projectId) {
    const project = await getMyProject(projectId);

    return {
        status:
            project?.status || 'in-progress',

        isDoneAll:
            Boolean(project?.isDoneAll),

        isPresentationApproved:
            Boolean(project?.isPresentationApproved),

        renderStatus:
            project?.renderStatus || ''
    };
}

/* =========================================================
   Account Manager Dashboard
========================================================= */

function isCompletedStatus(status) {
    return [
        'completed',
        'complete',
        'done'
    ].includes(status);
}

async function getAccountManagerDashboardData() {
    const projects = await getMyProjects();

    const safeProjects = Array.isArray(projects)
        ? projects
        : [];

    return {
        projects: safeProjects,

        statistics: {
            totalProjects:
                safeProjects.length,

            completedProjects:
                safeProjects.filter(
                    (project) =>
                        isCompletedStatus(project?.status)
                ).length,

            activeProjects:
                safeProjects.filter(
                    (project) =>
                        !isCompletedStatus(project?.status)
                ).length,

            projectsWithDeadline:
                safeProjects.filter(
                    (project) =>
                        Boolean(project?.deadline)
                ).length
        }
    };
}

/* =========================================================
   Named Exports
========================================================= */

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

    getMyProjectStatus,

    getAccountManagerDashboardData
};

/* =========================================================
   Default Export
========================================================= */

export default {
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

    getMyProjectStatus,

    getAccountManagerDashboardData
};