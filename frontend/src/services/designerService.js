// frontend/src/services/designerService.js

import { auth } from '../firebase';
import { getCurrentIdToken } from './authService';

/* =========================================================
   Configuration
========================================================= */

const API_BASE_URL = (
    import.meta.env.VITE_API_URL ||
    'http://localhost:8080/api'
).replace(/\/+$/, '');

/* =========================================================
   Authentication
========================================================= */

async function getAuthToken() {
    // Use the same Firebase-auth readiness logic as the login service.
    return getCurrentIdToken();
}

/* =========================================================
   Generic Request
========================================================= */

async function designerRequest(endpoint, options = {}) {
    const token = await getAuthToken();

    const {
        headers = {},
        ...restOptions
    } = options;

    const response = await fetch(
        `${API_BASE_URL}${endpoint}`,
        {
            ...restOptions,

            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                ...headers
            }
        }
    );

    let data = null;

    try {
        data = await response.json();
    } catch {
        data = null;
    }

    if (!response.ok) {
        const message =
            data?.message ||
            data?.error ||
            'حدث خطأ أثناء تنفيذ الطلب.';

        const error = new Error(message);

        error.status = response.status;
        error.data = data;

        throw error;
    }

    return data;
}

/* =========================================================
   Normalize Helpers
========================================================= */

function normalizeListResponse(response, possibleKeys = []) {
    if (Array.isArray(response)) {
        return response;
    }

    for (const key of possibleKeys) {
        if (Array.isArray(response?.[key])) {
            return response[key];
        }
    }

    if (Array.isArray(response?.data)) {
        return response.data;
    }

    return [];
}

function normalizeObjectResponse(response, possibleKeys = []) {
    if (response && typeof response === 'object') {
        for (const key of possibleKeys) {
            if (
                response[key] &&
                typeof response[key] === 'object'
            ) {
                return response[key];
            }
        }

        if (
            response.data &&
            typeof response.data === 'object'
        ) {
            return response.data;
        }
    }

    return response;
}

function requireValue(value, message) {
    if (!value) {
        throw new Error(message);
    }
}

/* =========================================================
   File Upload (ANY file type)

   1) نطلب من الـ backend توقيعًا: POST /api/designer/upload/signature
   2) نرفع الملف مباشرة من المتصفح إلى Cloudinary بهذا التوقيع.

   الملف لا يمر على Vercel، فلا يوجد حد 4.5 MB،
   ولا يتم تعريض API Secret في المتصفح.
========================================================= */

async function requestUploadSignature() {
    const data = await designerRequest(
        '/designer/upload/signature',
        {
            method: 'POST'
        }
    );

    if (!data?.signature) {
        throw new Error('تعذر تجهيز رفع الملف. حاول مرة أخرى.');
    }

    return data;
}

/**
 * Upload ANY file type.
 *
 * Returns: { url, fileName, mimeType, size, publicId }
 */
export async function uploadDesignerFile(file, onProgress = () => {}) {
    if (
        !file ||
        typeof file !== 'object' ||
        typeof file.name !== 'string'
    ) {
        throw new Error('اختار ملفًا صالحًا قبل الرفع.');
    }

    const signed = await requestUploadSignature();

    const formData = new FormData();

    formData.append('file', file);
    formData.append('api_key', signed.apiKey);
    formData.append('timestamp', String(signed.timestamp));
    formData.append('signature', signed.signature);
    formData.append('folder', signed.folder);

    const uploadUrl =
        `https://api.cloudinary.com/v1_1/${signed.cloudName}/auto/upload`;

    const result = await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();

        xhr.open('POST', uploadUrl);

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) {
                onProgress(
                    Math.min(
                        99,
                        Math.round((event.loaded / event.total) * 100)
                    )
                );
            }
        };

        xhr.onerror = () => {
            reject(
                new Error('تعذر الاتصال بخدمة التخزين أثناء رفع الملف.')
            );
        };

        xhr.ontimeout = () => {
            reject(new Error('انتهت مهلة رفع الملف. حاول مرة أخرى.'));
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
                data?.secure_url
            ) {
                resolve(data);
                return;
            }

            reject(
                new Error(
                    data?.error?.message ||
                    `فشل رفع الملف (HTTP ${xhr.status}).`
                )
            );
        };

        xhr.send(formData);
    });

    onProgress(100);

    return {
        url: result.secure_url,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: result.bytes || file.size,
        publicId: result.public_id
    };
}

/* =========================================================
   Projects
========================================================= */

/**
 * Get only projects assigned to the currently authenticated Designer.
 *
 * Backend decides whether the Designer is assigned as:
 * - Main Designer
 * - Presentation Designer
 */
export async function getMyProjects() {
    const response = await designerRequest(
        '/designer/projects',
        { method: 'GET' }
    );

    return normalizeListResponse(
        response,
        ['projects', 'items', 'results']
    );
}

/**
 * Get one project assigned to the currently authenticated Designer.
 */
export async function getMyProject(projectId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}`,
        { method: 'GET' }
    );

    return normalizeObjectResponse(response, ['project']);
}

/**
 * Get Designer project status.
 */
export async function getMyProjectStatus(projectId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    return designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}/status`,
        { method: 'GET' }
    );
}

/* =========================================================
   Project Updates
========================================================= */

/**
 * Designer can update only the fields that the backend allows.
 *
 * IMPORTANT:
 * The backend must enforce the actual permissions.
 * The frontend never decides authorization.
 */
export async function updateMyProject(projectId, projectData) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(projectData || {})
        }
    );

    return normalizeObjectResponse(response, ['project']);
}

/* =========================================================
   Checkpoints
========================================================= */

/**
 * Get checkpoints for an assigned project.
 */
export async function getProjectCheckpoints(projectId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}/checkpoints`,
        { method: 'GET' }
    );

    return normalizeListResponse(
        response,
        ['checkpoints', 'items', 'results']
    );
}

/**
 * Update a checkpoint.
 *
 * The backend must verify that this Designer is assigned to the project.
 */
export async function updateCheckpoint(
    projectId,
    checkpointId,
    checkpointData
) {
    requireValue(projectId, 'معرف المشروع غير موجود.');
    requireValue(checkpointId, 'معرف الـ Checkpoint غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(
            projectId
        )}/checkpoints/${encodeURIComponent(checkpointId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(checkpointData || {})
        }
    );

    return normalizeObjectResponse(
        response,
        ['checkpoint', 'project']
    );
}

/**
 * Mark checkpoint as completed.
 */
export async function completeCheckpoint(projectId, checkpointId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');
    requireValue(checkpointId, 'معرف الـ Checkpoint غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(
            projectId
        )}/checkpoints/${encodeURIComponent(checkpointId)}/complete`,
        { method: 'PUT' }
    );

    return normalizeObjectResponse(
        response,
        ['checkpoint', 'project']
    );
}

/**
 * Re-open a completed checkpoint.
 */
export async function reopenCheckpoint(projectId, checkpointId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');
    requireValue(checkpointId, 'معرف الـ Checkpoint غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(
            projectId
        )}/checkpoints/${encodeURIComponent(checkpointId)}/reopen`,
        { method: 'PUT' }
    );

    return normalizeObjectResponse(
        response,
        ['checkpoint', 'project']
    );
}

/**
 * Submit or resubmit a checkpoint file URL.
 * (ارفع الملف أولًا بـ uploadDesignerFile ثم مرر الرابط هنا.)
 */
export async function submitCheckpointFile(
    projectId,
    checkpointId,
    fileData = {}
) {
    const fileUrl = String(
        fileData.fileUrl || fileData.imageLink || ''
    ).trim();

    if (!fileUrl) {
        throw new Error(
            'رابط الملف مطلوب. ارفع الملف إلى التخزين أولاً ثم أضف رابطه.'
        );
    }

    return updateCheckpoint(projectId, checkpointId, {
        fileUrl,
        imageLink: fileUrl,
        fileName: String(fileData.fileName || '').trim()
    });
}

/* =========================================================
   Render
========================================================= */

/**
 * Update Render information.
 *
 * Supported legacy fields:
 * - renderFileLink
 * - renderFileName
 * - renderStatus
 */
export async function updateRender(projectId, renderData) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}/render`,
        {
            method: 'PUT',
            body: JSON.stringify(renderData || {})
        }
    );

    return normalizeObjectResponse(response, ['project']);
}

/**
 * Update Render status only.
 */
export async function updateRenderStatus(projectId, renderStatus) {
    return updateRender(projectId, { renderStatus });
}

/* =========================================================
   Presentation
========================================================= */

/**
 * Get presentation information for an assigned presentation project.
 */
export async function getPresentation(projectId) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}/presentation`,
        { method: 'GET' }
    );

    return normalizeObjectResponse(
        response,
        ['presentation', 'project']
    );
}

/**
 * Update presentation information.
 *
 * Supported legacy fields:
 * - presentationFileLink
 * - presentationFileName
 * - presenterNote
 */
export async function updatePresentation(projectId, presentationData) {
    requireValue(projectId, 'معرف المشروع غير موجود.');

    const response = await designerRequest(
        `/designer/projects/${encodeURIComponent(projectId)}/presentation`,
        {
            method: 'PUT',
            body: JSON.stringify(presentationData || {})
        }
    );

    return normalizeObjectResponse(
        response,
        ['presentation', 'project']
    );
}

/**
 * Update presentation file.
 */
export async function updatePresentationFile(projectId, fileData) {
    return updatePresentation(projectId, fileData);
}

/* =========================================================
   Tasks
========================================================= */

/**
 * Get tasks assigned to the current Designer.
 * Backend derives the Designer from Firebase authentication.
 */
export async function getMyTasks() {
    const response = await designerRequest(
        '/designer/tasks',
        { method: 'GET' }
    );

    return normalizeListResponse(
        response,
        ['tasks', 'items', 'results']
    );
}

/**
 * Get one assigned task.
 */
export async function getMyTask(taskId) {
    requireValue(taskId, 'معرف المهمة غير موجود.');

    const response = await designerRequest(
        `/designer/tasks/${encodeURIComponent(taskId)}`,
        { method: 'GET' }
    );

    return normalizeObjectResponse(response, ['task']);
}

/**
 * Update a task assigned to the current Designer.
 * The backend must verify that the task is assigned to this Designer.
 */
export async function updateMyTask(taskId, taskData) {
    requireValue(taskId, 'معرف المهمة غير موجود.');

    const response = await designerRequest(
        `/designer/tasks/${encodeURIComponent(taskId)}`,
        {
            method: 'PUT',
            body: JSON.stringify(taskData || {})
        }
    );

    return normalizeObjectResponse(response, ['task']);
}

/**
 * Update task status.
 */
export async function updateTaskStatus(taskId, status) {
    requireValue(taskId, 'معرف المهمة غير موجود.');
    requireValue(status, 'حالة المهمة غير موجودة.');

    const response = await designerRequest(
        `/designer/tasks/${encodeURIComponent(taskId)}/status`,
        {
            method: 'PUT',
            body: JSON.stringify({ status })
        }
    );

    return normalizeObjectResponse(response, ['task']);
}

/** Mark task as completed. */
export async function completeTask(taskId) {
    return updateTaskStatus(taskId, 'completed');
}

/** Move task back to in-progress. */
export async function startTask(taskId) {
    return updateTaskStatus(taskId, 'in-progress');
}

/** Move task back to pending. */
export async function resetTask(taskId) {
    return updateTaskStatus(taskId, 'pending');
}

/* =========================================================
   Task Files
========================================================= */

/**
 * Update task file information.
 *
 * Supported legacy fields:
 * - fileLink
 * - fileName
 */
export async function updateTaskFile(taskId, fileData) {
    requireValue(taskId, 'معرف المهمة غير موجود.');

    const response = await designerRequest(
        `/designer/tasks/${encodeURIComponent(taskId)}/file`,
        {
            method: 'PUT',
            body: JSON.stringify(fileData || {})
        }
    );

    return normalizeObjectResponse(response, ['task']);
}

/* =========================================================
   Dashboard
========================================================= */

const COMPLETED_STATUSES = ['completed', 'complete', 'done'];
const IN_PROGRESS_STATUSES = ['in-progress', 'in_progress', 'progress'];

/**
 * Build Designer dashboard data from assigned projects and tasks.
 */
export async function getDesignerDashboardData() {
    const [projects, tasks] = await Promise.all([
        getMyProjects(),
        getMyTasks()
    ]);

    const normalizedTasks = Array.isArray(tasks) ? tasks : [];
    const normalizedProjects = Array.isArray(projects) ? projects : [];

    const completedTasks = normalizedTasks.filter((task) =>
        COMPLETED_STATUSES.includes(task?.status)
    ).length;

    const inProgressTasks = normalizedTasks.filter((task) =>
        IN_PROGRESS_STATUSES.includes(task?.status)
    ).length;

    const pendingTasks = normalizedTasks.filter(
        (task) =>
            ![
                ...COMPLETED_STATUSES,
                ...IN_PROGRESS_STATUSES
            ].includes(task?.status)
    ).length;

    const completedProjects = normalizedProjects.filter((project) =>
        COMPLETED_STATUSES.includes(project?.status)
    ).length;

    const assignedMainProjects = normalizedProjects.filter((project) => {
        const designer = project?.assignedDesigner;

        if (designer && typeof designer === 'object') {
            return true;
        }

        return Boolean(project?.assignedDesignerId);
    }).length;

    const assignedPresentationProjects = normalizedProjects.filter(
        (project) => {
            const presenter = project?.assignedPresenter;

            if (presenter && typeof presenter === 'object') {
                return true;
            }

            return Boolean(project?.assignedPresenterId);
        }
    ).length;

    return {
        projects: normalizedProjects,
        tasks: normalizedTasks,

        stats: {
            totalProjects: normalizedProjects.length,
            completedProjects,
            totalTasks: normalizedTasks.length,
            completedTasks,
            inProgressTasks,
            pendingTasks,
            assignedMainProjects,
            assignedPresentationProjects
        }
    };
}

/* =========================================================
   Auth / Session Helpers
========================================================= */

/**
 * Check whether Firebase currently has an authenticated user.
 */
export function isDesignerAuthenticated() {
    return Boolean(auth.currentUser);
}

/**
 * Get current Firebase user.
 */
export function getDesignerFirebaseUser() {
    return auth.currentUser;
}

/* =========================================================
   Default Export
========================================================= */

const designerService = {
    getMyProjects,
    getMyProject,
    getMyProjectStatus,

    updateMyProject,

    getProjectCheckpoints,
    updateCheckpoint,
    submitCheckpointFile,
    completeCheckpoint,
    reopenCheckpoint,

    uploadDesignerFile,

    updateRender,
    updateRenderStatus,

    getPresentation,
    updatePresentation,
    updatePresentationFile,

    getMyTasks,
    getMyTask,
    updateMyTask,
    updateTaskStatus,
    completeTask,
    startTask,
    resetTask,
    updateTaskFile,

    getDesignerDashboardData,

    isDesignerAuthenticated,
    getDesignerFirebaseUser
};

export default designerService;
