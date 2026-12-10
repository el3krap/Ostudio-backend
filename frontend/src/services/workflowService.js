import { getCurrentIdToken } from './authService';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:8080/api').replace(/\/+$/, '');

async function request(endpoint, body, method = 'PUT') {
    const token = await getCurrentIdToken();

    const res = await fetch(`${API}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body || {}),
    });

    const data = await res.json().catch(() => null);

    if (!res.ok) {
        const err = new Error(data?.message || 'حدث خطأ.');
        err.status = res.status;
        throw err;
    }

    return data;
}

export const createCheckpoint = (projectId, body) =>
    request(`/workflow/projects/${projectId}/checkpoints`, body, 'POST');

// تعديل اسم الـ Checkpoint
export const updateCheckpoint = (projectId, checkpointId, body) =>
    request(`/workflow/projects/${projectId}/checkpoints/${checkpointId}`, body, 'PUT');

// حذف الـ Checkpoint نهائيًا
export const deleteCheckpoint = (projectId, checkpointId) =>
    request(`/workflow/projects/${projectId}/checkpoints/${checkpointId}`, null, 'DELETE');

export const reviewCheckpoint = (projectId, checkpointId, action, revisionNote = '') =>
    request(`/workflow/projects/${projectId}/checkpoints/${checkpointId}/review`, { action, revisionNote });

export const startRender = (projectId) =>
    request(`/workflow/projects/${projectId}/start-render`);

export const finishProject = (projectId) =>
    request(`/workflow/projects/${projectId}/finish`);