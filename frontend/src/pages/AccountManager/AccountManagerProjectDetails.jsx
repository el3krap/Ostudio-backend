// frontend/src/pages/AccountManager/AccountManagerProjectDetails.jsx

import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getActiveCoordinators,
    getMyProject,
    updateMyProject
} from '../../services/accountManagerService';

import {
    reviewCheckpoint,
    startRender,
    finishProject
} from '../../services/workflowService';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    formatDate,
    formatDateForInput,
    getBriefInfo,
    getCoordinatorName,
    getDesignerName,
    getPresenterName,
    getStatusLabel,
    isCompletedStatus,
    isUrl
} from '../../utils/accountManagerHelpers';

/* =========================================================
   Constants
========================================================= */

// رسالة النجاح: تظهر في منتصف الشاشة ثانية واحدة ثم تختفي تدريجيًا خلال ثانية
const SUCCESS_VISIBLE_MS = 1000;
const SUCCESS_FADE_MS = 1000;

/* =========================================================
   Helpers
========================================================= */

function buildFormFromProject(project) {
    return {
        projectName: project?.projectName || '',
        // نعرض النص فقط في خانة الـ Brief (وليس رابط الملف)
        brief: getBriefInfo(project).text,
        description: project?.description || '',
        startDate: formatDateForInput(project?.startDate),
        deadline: formatDateForInput(project?.deadline),
        managerNotes: project?.managerNotes || ''
    };
}

function isImageFile(url, name) {
    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

function getCheckpointFile(checkpoint) {
    return {
        url: checkpoint?.fileUrl || checkpoint?.imageLink || '',
        name: checkpoint?.fileName || ''
    };
}

function isCheckpointApproved(checkpoint) {
    return (
        checkpoint?.reviewStatus === 'approved' ||
        checkpoint?.status === 'approved' ||
        checkpoint?.isCompleted === true
    );
}

/** approved | revision | review | waiting */
function getCheckpointState(checkpoint) {
    if (isCheckpointApproved(checkpoint)) return 'approved';

    if (
        checkpoint?.reviewStatus === 'revision_requested' ||
        checkpoint?.status === 'revision_requested'
    ) return 'revision';

    if (getCheckpointFile(checkpoint).url) return 'review';

    return 'waiting';
}

const CHECKPOINT_STATE_LABELS = {
    approved: 'Done ✓',
    revision: 'تعديل مطلوب',
    review: 'بانتظار مراجعتك',
    waiting: 'جاري التجهيز'
};

function getBigStatusClass(status) {
    if (isCompletedStatus(status)) return 'completed';
    if (status === 'pending') return 'pending';

    return 'progress';
}

/* =========================================================
   Component
========================================================= */

const AccountManagerProjectDetails = () => {
    const navigate = useNavigate();
    const { projectId } = useParams();

    const [user, setUser] = useState(null);
    const [project, setProject] = useState(null);
    const [coordinators, setCoordinators] = useState([]);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [successFading, setSuccessFading] = useState(false);

    const [isEditing, setIsEditing] = useState(false);

    const [formData, setFormData] = useState(buildFormFromProject(null));

    /* =========================================================
       Current User
    ========================================================= */

    useEffect(() => {
        const currentUser = getCurrentUser();

        if (!currentUser || currentUser.role !== 'account_manager') {
            navigate('/login', { replace: true });
            return;
        }

        setUser(currentUser);
    }, [navigate]);

    /* =========================================================
       Load Project
    ========================================================= */

    const loadProject = useCallback(async (showLoader = true) => {
        if (!projectId) {
            setError('معرف المشروع غير موجود.');
            setLoading(false);
            return;
        }

        try {
            if (showLoader) {
                setLoading(true);
            }

            setError('');

            const data = await getMyProject(projectId);

            if (!data) {
                throw new Error('لم يتم العثور على المشروع.');
            }

            setProject(data);
            setFormData(buildFormFromProject(data));

            // لعرض اسم الـ Coordinator لو رجع الـ backend الـ ID فقط
            getActiveCoordinators()
                .then((list) =>
                    setCoordinators(Array.isArray(list) ? list : [])
                )
                .catch(() => setCoordinators([]));
        } catch (err) {
            console.error('Account Manager Project Error:', err);

            if (err?.status === 401 || err?.status === 403) {
                navigate('/login', { replace: true });
                return;
            }

            setError(err?.message || 'حدث خطأ أثناء تحميل المشروع.');
        } finally {
            if (showLoader) {
                setLoading(false);
            }
        }
    }, [projectId, navigate]);

    useEffect(() => {
        if (user && projectId) {
            loadProject();
        }
    }, [user, projectId, loadProject]);

    /* =========================================================
       Success Toast Timer
       - تظهر في منتصف الشاشة ثانية واحدة
       - بعدها تختفي تدريجيًا خلال ثانية واحدة
    ========================================================= */

    useEffect(() => {
        if (!success) {
            return undefined;
        }

        setSuccessFading(false);

        const fadeTimer = setTimeout(() => {
            setSuccessFading(true);
        }, SUCCESS_VISIBLE_MS);

        const hideTimer = setTimeout(() => {
            setSuccess('');
            setSuccessFading(false);
        }, SUCCESS_VISIBLE_MS + SUCCESS_FADE_MS);

        return () => {
            clearTimeout(fadeTimer);
            clearTimeout(hideTimer);
        };
    }, [success]);

    /* =========================================================
       Form
    ========================================================= */

    const handleInputChange = (event) => {
        const { name, value } = event.target;

        setFormData((current) => ({
            ...current,
            [name]: value
        }));
    };

    const handleStartEditing = () => {
        setSuccess('');
        setError('');
        setIsEditing(true);
    };

    const handleCancelEditing = () => {
        if (project) {
            setFormData(buildFormFromProject(project));
        }

        setIsEditing(false);
        setError('');
    };

    /* =========================================================
       Workflow (Done / Edit / Start Render / Finished)
    ========================================================= */

    const [busy, setBusy] = useState('');
    const [openEditId, setOpenEditId] = useState(null);
    const [drafts, setDrafts] = useState({});

    const applyResponse = async (response) => {
        if (response?.project?._id) {
            setProject(response.project);
        } else {
            await loadProject(false);
        }
    };

    // بترجّع true لو العملية نجحت، و false لو فشلت
    const runAction = async (key, action, successMessage) => {
        try {
            setBusy(key);
            setError('');
            setSuccess('');

            const response = await action();
            await applyResponse(response);

            setSuccess(successMessage);

            return true;
        } catch (err) {
            setError(err?.message || 'تعذر تنفيذ العملية.');

            return false;
        } finally {
            setBusy('');
        }
    };

    const handleReview = (checkpoint, action) => {
        const id = checkpoint?._id || checkpoint?.id;
        const note = (drafts[id] || '').trim();

        if (action === 'request_revision' && !note) {
            setError('اكتب التعديل المطلوب قبل الإرسال.');
            return;
        }

        runAction(
            String(id),
            () => reviewCheckpoint(projectId, id, action, note),
            action === 'approve' ? 'تم اعتماد التصميم.' : 'تم إرسال التعليق للمصمم.'
        ).then((ok) => {
            if (ok && action === 'request_revision') {
                setOpenEditId(null);
                setDrafts((d) => ({ ...d, [id]: '' }));
            }
        });
    };

    const handleStartRender = () =>
        runAction('render', () => startRender(projectId), 'تم بدء مرحلة الـ Render.');

    const handleFinish = () =>
        runAction('finish', () => finishProject(projectId), 'تم إنهاء المشروع.');

    /* =========================================================
       Save
    ========================================================= */

    const handleSave = async (event) => {
        event.preventDefault();

        if (!projectId) return;

        if (!formData.projectName.trim()) {
            setError('اسم المشروع مطلوب.');
            return;
        }

        try {
            setSaving(true);
            setError('');
            setSuccess('');

            const briefInfo = getBriefInfo(project);

            // لو لم يكتب المستخدم نصًا وكان الرابط محفوظًا داخل brief، نحافظ عليه
            const briefValue =
                formData.brief.trim() ||
                (isUrl(project?.brief) ? project.brief : '');

            const payload = {
                projectName: formData.projectName.trim(),
                brief: briefValue,
                description: formData.description.trim(),
                startDate: formData.startDate || null,
                deadline: formData.deadline || null,
                managerNotes: formData.managerNotes.trim()
            };

            // الحفاظ على بيانات الملف المرفق حتى لا تضيع عند التعديل
            if (briefInfo.url) {
                payload.briefFileUrl = briefInfo.url;
                payload.briefFileName = briefInfo.fileName;
            }

            const updatedProject = await updateMyProject(projectId, payload);

            const newProject = updatedProject || {
                ...project,
                ...payload
            };

            setProject(newProject);
            setFormData(buildFormFromProject(newProject));
            setIsEditing(false);

            setSuccess('تم تحديث بيانات المشروع بنجاح.');
        } catch (err) {
            console.error('Update Project Error:', err);

            setError(err?.message || 'حدث خطأ أثناء تحديث المشروع.');
        } finally {
            setSaving(false);
        }
    };

    /* =========================================================
       Navigation
    ========================================================= */

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (err) {
            console.error('Logout Error:', err);
        } finally {
            navigate('/login', { replace: true });
        }
    };

    const handleBack = () => {
        navigate('/account-manager/dashboard');
    };

    /* =========================================================
       Loading / Not Found
    ========================================================= */

    if (!user || loading) {
        return (
            <Loading fullScreen message="جاري تحميل تفاصيل المشروع..." />
        );
    }

    if (!project) {
        return (
            <div className="project-details-page">

                <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

                <main className="empty-project">

                    <div className="empty-icon">📂</div>

                    <h1>المشروع غير موجود</h1>

                    <p>
                        لم نتمكن من العثور على المشروع المطلوب أو ليس لديك
                        صلاحية الوصول إليه.
                    </p>

                    <button type="button" onClick={handleBack}>
                        العودة للمشاريع
                    </button>

                </main>

                <style>{`
                    .empty-project { min-height: 100vh; padding-top: 150px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #f8fafc; direction: rtl; text-align: center; }
                    .empty-icon { width: 70px; height: 70px; border-radius: 18px; background: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 30px; margin-bottom: 15px; }
                    .empty-project h1 { margin: 0 0 8px; font-size: 24px; }
                    .empty-project p { margin: 0 0 20px; color: #64748b; }
                    .empty-project button { border: none; background: #111827; color: #ffffff; border-radius: 10px; padding: 12px 18px; cursor: pointer; font-weight: 800; }
                `}</style>
            </div>
        );
    }

    /* =========================================================
       Derived
    ========================================================= */

    const briefInfo = getBriefInfo(project);
    const checkpoints = Array.isArray(project.checkpoints)
        ? project.checkpoints
        : [];
    const completed = isCompletedStatus(project.status);

    const approvedCount = checkpoints.filter(isCheckpointApproved).length;
    const allApproved = checkpoints.length > 0 && approvedCount === checkpoints.length;
    const renderStarted = Boolean(project.isDoneAll);

    const progress = checkpoints.length
        ? Math.round((approvedCount / checkpoints.length) * 100)
        : 0;

    const designerName = getDesignerName(project) || 'لم يتم التعيين بعد';
    const presenterName = getPresenterName(project) || 'لم يتم التعيين بعد';

    /* =========================================================
       Render
    ========================================================= */

    return (
        <div className="project-details-page">

            <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

            <main className="details-container">

                {/* Back button — far left, arrow pointing left */}

                <div className="back-row">
                    <button
                        type="button"
                        className="back-button"
                        onClick={handleBack}
                    >
                        <span>العودة للمشاريع</span>
                        <span aria-hidden="true">←</span>
                    </button>
                </div>

                {/* Header */}

                <section className="details-header">

                    <div className="title-row">

                        <div className="project-title-icon">📁</div>

                        <div>
                            <h1>
                                {project.projectName || 'مشروع بدون اسم'}
                            </h1>
                        </div>

                    </div>

                </section>

                {/* Error Alert */}

                {error && (
                    <div className="alert error-alert">
                        <span>⚠️</span>
                        <span>{error}</span>
                        <button type="button" onClick={() => setError('')}>×</button>
                    </div>
                )}

                {/* Main Grid */}

                <div className="details-grid">

                    {/* Main Details */}

                    <section className="main-card">

                        <div className="card-header">

                            <div>
                                <h2>بيانات المشروع</h2>
                            </div>

                            <div className="card-header-actions">

                                {!isEditing && (
                                    <button
                                        type="button"
                                        className="edit-button"
                                        onClick={handleStartEditing}
                                    >
                                        تعديل
                                    </button>
                                )}

                            </div>

                        </div>

                        {isEditing ? (

                            <form className="project-form" onSubmit={handleSave}>

                                <div className="form-group full-width">
                                    <label>اسم المشروع</label>
                                    <input
                                        type="text"
                                        name="projectName"
                                        value={formData.projectName}
                                        onChange={handleInputChange}
                                        placeholder="اسم المشروع"
                                        required
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>Brief</label>
                                    <input
                                        type="text"
                                        name="brief"
                                        value={formData.brief}
                                        onChange={handleInputChange}
                                        placeholder="اسم / وصف الـ Brief"
                                        disabled={saving}
                                    />
                                    {briefInfo.url && (
                                        <small className="hint">
                                            الملف المرفق محفوظ ولن يتأثر بالتعديل.
                                        </small>
                                    )}
                                </div>

                                <div className="form-group full-width">
                                    <label>وصف المشروع</label>
                                    <textarea
                                        name="description"
                                        value={formData.description}
                                        onChange={handleInputChange}
                                        rows="5"
                                        placeholder="وصف المشروع..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-row">

                                    <div className="form-group">
                                        <label>تاريخ البداية</label>
                                        <input
                                            type="date"
                                            name="startDate"
                                            value={formData.startDate}
                                            onChange={handleInputChange}
                                            disabled={saving}
                                        />
                                    </div>

                                    <div className="form-group">
                                        <label>الموعد النهائي</label>
                                        <input
                                            type="date"
                                            name="deadline"
                                            value={formData.deadline}
                                            onChange={handleInputChange}
                                            disabled={saving}
                                        />
                                    </div>

                                </div>

                                <div className="form-group full-width">
                                    <label>ملاحظات المدير</label>
                                    <textarea
                                        name="managerNotes"
                                        value={formData.managerNotes}
                                        onChange={handleInputChange}
                                        rows="4"
                                        placeholder="ملاحظات المدير..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-actions">

                                    <button
                                        type="button"
                                        className="cancel-button"
                                        onClick={handleCancelEditing}
                                        disabled={saving}
                                    >
                                        إلغاء
                                    </button>

                                    <button
                                        type="submit"
                                        className="save-button"
                                        disabled={saving}
                                    >
                                        {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
                                    </button>

                                </div>

                            </form>

                        ) : (

                            <div className="details-content">

                                {/* Project name */}
                                <div className="info-item full">
                                    <span>اسم المشروع</span>
                                    <strong>
                                        {project.projectName || 'غير محدد'}
                                    </strong>
                                </div>

                                {/* Brief — directly under the project name */}
                                <div className="info-item full brief-item">

                                    <span>Brief</span>

                                    {briefInfo.text && (
                                        <p>{briefInfo.text}</p>
                                    )}

                                    {briefInfo.url ? (
                                        <a
                                            href={briefInfo.url}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="brief-link"
                                            dir="auto"
                                            title={briefInfo.fileName}
                                        >
                                            📎 {briefInfo.fileName || 'فتح ملف الـ Brief'}
                                        </a>
                                    ) : (
                                        !briefInfo.text && <strong>غير محدد</strong>
                                    )}

                                </div>

                                <div className="info-item full">
                                    <span>الوصف</span>
                                    <p>{project.description || 'لا يوجد وصف.'}</p>
                                </div>

                                <div className="info-item">
                                    <span>تاريخ البداية</span>
                                    <strong>{formatDate(project.startDate, 'long')}</strong>
                                </div>

                                <div className="info-item">
                                    <span>الموعد النهائي</span>
                                    <strong>{formatDate(project.deadline, 'long')}</strong>
                                </div>

                                <div className="info-item full">
                                    <span>Coordinator المسؤول</span>
                                    <strong>
                                        {getCoordinatorName(project, coordinators)}
                                    </strong>
                                </div>

                                <div className="info-item full">
                                    <span>Manager's Notes</span>
                                    <p>{project.managerNotes || 'لا توجد ملاحظات.'}</p>
                                </div>

                                <div className="info-item full">
                                    <span>Coordinator's Notes</span>
                                    <p>{project.coordinatorNotes || 'لا توجد ملاحظات.'}</p>
                                </div>

                            </div>

                        )}

                    </section>

                    {/* Side Panel */}

                    <aside className="side-column">

                        {/* Status */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>حالة المشروع</h2>
                            </div>

                            <div className="status-display">
                                <span
                                    className={`big-status ${getBigStatusClass(
                                        project.status
                                    )}`}
                                >
                                    {getStatusLabel(project.status)}
                                </span>
                            </div>

                            <div className="status-actions">

                                {!completed && (
                                    <button
                                        type="button"
                                        className="complete-button"
                                        disabled={!allApproved || busy === 'finish'}
                                        onClick={handleFinish}
                                    >
                                        {busy === 'finish' ? 'جاري الإنهاء...' : 'Finished'}
                                    </button>
                                )}

                            </div>

                        </section>

                        {/* Assignments (read-only) */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>التعيينات</h2>
                            </div>

                            <div className="person-row">
                                <div className="person-icon designer">🎨</div>

                                <div className="person-info">
                                    <span>Designer</span>
                                    <strong>{designerName}</strong>
                                </div>
                            </div>

                            <div className="person-row">
                                <div className="person-icon presenter">🖥️</div>

                                <div className="person-info">
                                    <span>Presentation Designer</span>
                                    <strong>{presenterName}</strong>
                                </div>
                            </div>

                            <div className="assignment-note">
                                يتم تحديد فريق العمل من خلال الـ Coordinator.
                            </div>

                        </section>

                    </aside>

                </div>

                {/* =================================================
                    Checkpoints (full width)
                ================================================= */}

                <section className="cp-card">

                    <div className="cp-card-header">

                        <div>
                            <h2>Checkpoints</h2>
                        </div>

                        <span className="cp-counter">
                            approved {approvedCount}/{checkpoints.length}
                        </span>

                    </div>

                    {checkpoints.length > 0 && (
                        <div className="cp-progress">
                            <div className="cp-progress-track">
                                <div
                                    className="cp-progress-bar"
                                    style={{ width: `${progress}%` }}
                                />
                            </div>
                            <span>{progress}%</span>
                        </div>
                    )}

                    {checkpoints.length === 0 ? (

                        <div className="cp-empty">
                            <span>📋</span>
                            <span>لا توجد مراحل مسجلة للمشروع حتى الآن.</span>
                        </div>

                    ) : (

                        <>
                            <div className="cp-list">

                                {checkpoints.map((checkpoint, index) => {

                                    const id = checkpoint?._id || checkpoint?.id;
                                    const file = getCheckpointFile(checkpoint);
                                    const state = getCheckpointState(checkpoint);
                                    const approved = state === 'approved';
                                    const isBusy = busy === String(id);
                                    const canReview = Boolean(file.url) && !approved && !renderStarted;
                                    const editOpen = openEditId === id && id !== undefined;

                                    return (
                                        <div
                                            className="cp-row"
                                            key={id || `cp-${index}`}
                                        >

                                            {/* 1) Left: the checkpoint title */}

                                            <div className={`cp-box cp-title-box state-${state}`}>

                                                <span className="cp-index">{index + 1}</span>

                                                <strong dir="auto">
                                                    {checkpoint?.title || `Checkpoint ${index + 1}`}
                                                </strong>

                                                {(checkpoint?.description || checkpoint?.note) && (
                                                    <small dir="auto">
                                                        {checkpoint.description || checkpoint.note}
                                                    </small>
                                                )}

                                                <div className="cp-state-row">
                                                    <span className={`cp-state ${state}`}>
                                                        {CHECKPOINT_STATE_LABELS[state]}
                                                    </span>
                                                </div>

                                            </div>

                                            {/* 2) Middle: the design uploaded by the designer */}

                                            <div className={`cp-box cp-design-box ${approved ? 'approved' : ''}`}>

                                                {approved && (
                                                    <span className="cp-approved-mark" title="تم الاعتماد">✓</span>
                                                )}

                                                {file.url ? (
                                                    isImageFile(file.url, file.name) ? (
                                                        <a
                                                            href={file.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="cp-image-link"
                                                        >
                                                            <img
                                                                src={file.url}
                                                                alt={checkpoint?.title || 'التصميم'}
                                                            />
                                                        </a>
                                                    ) : (
                                                        <a
                                                            href={file.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="cp-file-link"
                                                        >
                                                            <span>📎</span>
                                                            <strong dir="auto">{file.name || 'ملف التصميم'}</strong>
                                                            <small>فتح الملف ↗</small>
                                                        </a>
                                                    )
                                                ) : (
                                                    <div className="cp-design-empty">
                                                        <span>🖼️</span>
                                                        <small>سيظهر هنا التصميم بعد أن يرفعه المصمم</small>
                                                    </div>
                                                )}

                                            </div>

                                            {/* 3) Right: Done / Edit + comment */}

                                            <div className="cp-box cp-actions-box">

                                                <div className="cp-buttons">

                                                    <button
                                                        type="button"
                                                        className={`cp-done ${approved ? 'is-done' : ''}`}
                                                        disabled={!canReview || isBusy}
                                                        onClick={() => handleReview(checkpoint, 'approve')}
                                                    >
                                                        {approved ? 'Done ✓' : 'Done'}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        className="cp-edit"
                                                        disabled={!canReview || isBusy}
                                                        onClick={() => setOpenEditId(editOpen ? null : id)}
                                                    >
                                                        Edit
                                                    </button>

                                                </div>

                                                {editOpen && (
                                                    <div className="cp-edit-box">

                                                        <textarea
                                                            rows={3}
                                                            dir="auto"
                                                            placeholder="اكتب التعديل المطلوب للمصمم..."
                                                            value={drafts[id] || ''}
                                                            onChange={(event) =>
                                                                setDrafts((previous) => ({
                                                                    ...previous,
                                                                    [id]: event.target.value
                                                                }))
                                                            }
                                                            disabled={isBusy}
                                                        />

                                                        <button
                                                            type="button"
                                                            className="cp-send"
                                                            disabled={isBusy || !(drafts[id] || '').trim()}
                                                            onClick={() =>
                                                                handleReview(checkpoint, 'request_revision')
                                                            }
                                                        >
                                                            {isBusy ? 'جاري الإرسال...' : 'إرسال التعليق'}
                                                        </button>

                                                    </div>
                                                )}

                                                {checkpoint?.revisionNote && !approved && (
                                                    <div className="cp-comment">
                                                        <span>تعليق المراجعة للمصمم</span>
                                                        <p dir="auto">{checkpoint.revisionNote}</p>
                                                    </div>
                                                )}

                                            </div>

                                        </div>
                                    );
                                })}

                            </div>

                            {/* Start Render (centered under the checkpoints) */}

                            <div className="cp-start-render">

                                <button
                                    type="button"
                                    className={`start-render-button ${renderStarted ? 'started' : ''}`}
                                    disabled={!allApproved || renderStarted || busy === 'render'}
                                    onClick={handleStartRender}
                                >
                                    {busy === 'render'
                                        ? 'جاري البدء...'
                                        : renderStarted
                                            ? 'Render Started ✓'
                                            : 'Start Render'}
                                </button>

                            </div>
                        </>

                    )}

                </section>

                {/* =================================================
                    Files: Render + Presentation
                ================================================= */}

                <section className="files-card">

                    <div className="section-title-block">
                        <h2>ملفات المشروع</h2>
                    </div>

                    <div className="files-grid">

                        {/* Render */}

                        <div className="file-field">

                            <div className="file-field-head">
                                <div className="file-icon">🎬</div>
                                <div>
                                    <span>Render</span>
                                    <strong>Final Render</strong>
                                </div>
                            </div>

                            <div className="file-field-body">

                                {project.renderFileLink ? (
                                    <>
                                        {isImageFile(project.renderFileLink, project.renderFileName) && (
                                            <a
                                                href={project.renderFileLink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="file-preview"
                                            >
                                                <img
                                                    src={project.renderFileLink}
                                                    alt="Render"
                                                />
                                            </a>
                                        )}

                                        <a
                                            href={project.renderFileLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="file-open"
                                        >
                                            <span dir="auto">
                                                {project.renderFileName || 'فتح ملف الـ Render'}
                                            </span>
                                            <b>↗</b>
                                        </a>
                                    </>
                                ) : (
                                    <div className="file-empty">
                                        {renderStarted
                                            ? 'تم بدء الـ Render. في انتظار رفع المصمم للملف.'
                                            : 'لا يوجد ملف Render حتى الآن.'}
                                    </div>
                                )}

                            </div>

                        </div>

                        {/* Presentation */}

                        <div className="file-field">

                            <div className="file-field-head">
                                <div className="file-icon presentation-file">🖥️</div>
                                <div>
                                    <span>Presentation</span>
                                    <strong>Presentation File</strong>
                                </div>
                            </div>

                            <div className="file-field-body">

                                {project.presentationFileLink ? (
                                    <>
                                        {isImageFile(project.presentationFileLink, project.presentationFileName) && (
                                            <a
                                                href={project.presentationFileLink}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="file-preview"
                                            >
                                                <img
                                                    src={project.presentationFileLink}
                                                    alt="Presentation"
                                                />
                                            </a>
                                        )}

                                        <a
                                            href={project.presentationFileLink}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="file-open"
                                        >
                                            <span dir="auto">
                                                {project.presentationFileName || 'فتح العرض التقديمي'}
                                            </span>
                                            <b>↗</b>
                                        </a>
                                    </>
                                ) : (
                                    <div className="file-empty">
                                        لا يوجد ملف عرض حتى الآن.
                                    </div>
                                )}

                            </div>

                        </div>

                    </div>

                </section>

            </main>

            {/* Success Toast: منتصف الشاشة وبيختفي تدريجيًا */}

            {success && (
                <div
                    className={`success-toast ${successFading ? 'fading' : ''}`}
                    role="status"
                >
                    <span>✓</span>
                    <div>{success}</div>
                    <button
                        type="button"
                        onClick={() => {
                            setSuccess('');
                            setSuccessFading(false);
                        }}
                    >
                        ×
                    </button>
                </div>
            )}

            <style>{`

                * { box-sizing: border-box; }

                .project-details-page {
                    min-height: 100vh;
                    background: linear-gradient(135deg, #f8fafc 0%, #eef2f7 100%);
                    direction: rtl;
                    color: #172033;
                }

                .details-container {
                    width: min(1250px, calc(100% - 40px));
                    margin: 0 auto;
                    padding: 95px 0 55px;
                }

                /* Back button — far left */

                .back-row {
                    display: flex;
                    justify-content: flex-end; /* RTL: flex-end = far left */
                    margin-bottom: 12px;
                }

                .back-button {
                    display: inline-flex;
                    align-items: center;
                    gap: 8px;
                    border: none;
                    background: transparent;
                    color: #475569;
                    padding: 4px 0;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 16px;
                    font-weight: 900;
                }

                .back-button:hover { color: #111827; }

                .back-button span:last-child { font-size: 21px; line-height: 1; font-weight: 900; }

                .details-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 20px;
                    margin-bottom: 25px;
                }

                .title-row {
                    display: flex;
                    align-items: center;
                    gap: 15px;
                }

                .project-title-icon {
                    width: 57px;
                    height: 57px;
                    border-radius: 15px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #eef2ff;
                    font-size: 26px;
                    flex-shrink: 0;
                }

                .title-row h1 {
                    margin: 0 0 4px;
                    font-size: 29px;
                    font-weight: 900;
                    letter-spacing: -0.5px;
                }

                .alert {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    padding: 14px 16px;
                    margin-bottom: 20px;
                    border-radius: 12px;
                    font-size: 13px;
                    font-weight: 700;
                }

                .alert button {
                    margin-right: auto;
                    border: none;
                    background: transparent;
                    font-size: 20px;
                    cursor: pointer;
                }

                .error-alert { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }

                /* Success Toast (center of the screen, fades out) */

                .success-toast {
                    position: fixed;
                    top: 50%;
                    left: 50%;
                    transform: translate(-50%, -50%);
                    z-index: 10000;
                    width: min(560px, calc(100% - 40px));
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    padding: 14px 16px;
                    border-radius: 12px;
                    background: #f0fdf4;
                    border: 1px solid #bbf7d0;
                    color: #166534;
                    font-size: 13px;
                    font-weight: 700;
                    box-shadow: 0 18px 50px rgba(15, 23, 42, 0.18);
                    opacity: 1;
                    transition: opacity ${SUCCESS_FADE_MS}ms ease;
                }

                .success-toast > div { flex: 1; }

                .success-toast button {
                    border: none;
                    background: transparent;
                    color: inherit;
                    font-size: 20px;
                    cursor: pointer;
                }

                .success-toast.fading {
                    opacity: 0;
                    pointer-events: none;
                }

                .details-grid {
                    display: grid;
                    grid-template-columns: minmax(0, 1.55fr) minmax(310px, 0.75fr);
                    gap: 22px;
                    align-items: start;
                }

                .main-card,
                .side-card,
                .files-card,
                .cp-card {
                    background: #ffffff;
                    border: 1px solid #e2e8f0;
                    border-radius: 18px;
                    box-shadow: 0 10px 30px rgba(15, 23, 42, 0.045);
                }

                .main-card { padding: 24px; }

                .card-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 15px;
                    margin-bottom: 24px;
                }

                .card-header h2 { margin: 0 0 5px; font-size: 20px; font-weight: 900; }

                .card-header-actions {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    flex-wrap: wrap;
                }

                .edit-button {
                    min-height: 39px;
                    padding: 0 13px;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #334155;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .edit-button:hover { background: #f8fafc; }

                .details-content {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 13px;
                }

                .info-item {
                    min-width: 0;
                    padding: 13px;
                    border: 1px solid #e2e8f0;
                    border-radius: 12px;
                    background: #f8fafc;
                }

                .info-item.full { grid-column: 1 / -1; }

                .info-item > span {
                    display: block;
                    margin-bottom: 6px;
                    color: #94a3b8;
                    font-size: 10px;
                    font-weight: 800;
                }

                .info-item strong {
                    display: block;
                    color: #334155;
                    font-size: 13px;
                    line-height: 1.7;
                    overflow-wrap: anywhere;
                }

                .info-item p {
                    margin: 0;
                    color: #475569;
                    font-size: 13px;
                    line-height: 1.8;
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                }

                .brief-item p { margin-bottom: 8px; }

                .brief-link {
                    display: block;
                    max-width: 100%;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    text-align: right;
                    color: #1d4ed8;
                    font-size: 13px;
                    font-weight: 700;
                    text-decoration: underline;
                    text-underline-offset: 3px;
                    cursor: pointer;
                }

                .brief-link:hover { color: #1e40af; }

                .project-form {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 15px;
                }

                .form-group { min-width: 0; }
                .form-group.full-width { grid-column: 1 / -1; }

                .form-group label {
                    display: block;
                    margin-bottom: 7px;
                    color: #334155;
                    font-size: 12px;
                    font-weight: 800;
                }

                .form-group input,
                .form-group textarea {
                    width: 100%;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #1e293b;
                    font-family: inherit;
                    font-size: 13px;
                    outline: none;
                    transition: border-color 0.2s ease, box-shadow 0.2s ease;
                }

                .form-group input { min-height: 44px; padding: 0 12px; }
                .form-group textarea { padding: 11px 12px; resize: vertical; line-height: 1.7; }

                .form-group input:focus,
                .form-group textarea:focus {
                    border-color: #64748b;
                    box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.1);
                }

                .form-group input:disabled,
                .form-group textarea:disabled { background: #f8fafc; opacity: 0.7; }

                .hint {
                    display: block;
                    margin-top: 6px;
                    color: #64748b;
                    font-size: 11px;
                }

                .form-row {
                    grid-column: 1 / -1;
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 15px;
                }

                .form-actions {
                    grid-column: 1 / -1;
                    display: flex;
                    justify-content: flex-end;
                    gap: 10px;
                    margin-top: 5px;
                }

                .cancel-button,
                .save-button {
                    min-height: 42px;
                    padding: 0 16px;
                    border-radius: 10px;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .cancel-button { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }
                .save-button { border: none; background: #111827; color: #ffffff; }

                .cancel-button:disabled,
                .save-button:disabled { opacity: 0.55; cursor: not-allowed; }

                .side-column { display: flex; flex-direction: column; gap: 17px; }

                .side-card { padding: 19px; }

                .side-card-header {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    margin-bottom: 15px;
                }

                .side-card-header h2 { margin: 0; font-size: 15px; font-weight: 900; }

                .status-display { margin-bottom: 13px; }

                .big-status {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    min-height: 53px;
                    border-radius: 12px;
                    font-size: 13px;
                    font-weight: 900;
                }

                .big-status.completed { background: #dcfce7; color: #166534; }
                .big-status.progress { background: #fef3c7; color: #92400e; }
                .big-status.pending { background: #e2e8f0; color: #475569; }

                .status-actions button {
                    width: 100%;
                    min-height: 40px;
                    border-radius: 10px;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .complete-button { border: none; background: #166534; color: #ffffff; }
                .status-actions button:disabled { opacity: 0.55; cursor: not-allowed; }

                .person-row { display: flex; align-items: center; gap: 11px; padding: 11px 0 8px; }

                .person-row:not(:first-of-type) { border-top: 1px solid #e2e8f0; margin-top: 12px; padding-top: 16px; }

                .person-icon {
                    width: 39px;
                    height: 39px;
                    border-radius: 11px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 17px;
                    flex-shrink: 0;
                }

                .person-icon.designer { background: #ede9fe; }
                .person-icon.presenter { background: #dbeafe; }

                .person-info { min-width: 0; }

                .person-info span {
                    display: block;
                    margin-bottom: 3px;
                    color: #94a3b8;
                    font-size: 9px;
                    font-weight: 700;
                }

                .person-info strong {
                    display: block;
                    color: #334155;
                    font-size: 12px;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    max-width: 210px;
                }

                .assignment-note {
                    margin-top: 14px;
                    padding: 10px;
                    border-radius: 10px;
                    background: #f8fafc;
                    color: #64748b;
                    font-size: 10px;
                    line-height: 1.6;
                }

                /* =============================================
                   Checkpoints
                ============================================= */

                .cp-card { margin-top: 22px; padding: 23px; }

                .cp-card-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 15px;
                    margin-bottom: 14px;
                }

                .cp-card-header h2 { margin: 0 0 5px; font-size: 19px; font-weight: 900; direction: ltr; text-align: right; }

                .cp-counter {
                    padding: 6px 11px;
                    border-radius: 999px;
                    background: #f1f5f9;
                    color: #475569;
                    font-size: 11px;
                    font-weight: 900;
                    direction: ltr;
                    white-space: nowrap;
                }

                .cp-progress { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }

                .cp-progress-track {
                    flex: 1;
                    height: 7px;
                    overflow: hidden;
                    border-radius: 999px;
                    background: #e2e8f0;
                }

                .cp-progress-bar {
                    height: 100%;
                    border-radius: inherit;
                    background: #16a34a;
                    transition: width 0.3s ease;
                }

                .cp-progress > span { min-width: 32px; color: #475569; font-size: 11px; font-weight: 900; }

                .cp-empty {
                    min-height: 150px;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: center;
                    gap: 12px;
                    padding: 22px;
                    border: 2px dashed #cbd5e1;
                    border-radius: 15px;
                    background: #f8fafc;
                    color: #94a3b8;
                    font-size: 12px;
                    text-align: center;
                }

                .cp-empty > span:first-child { font-size: 26px; }

                /* Rows: [title | design | buttons] — left to right */

                .cp-list { display: flex; flex-direction: column; gap: 14px; }

                .cp-row {
                    direction: ltr;
                    display: grid;
                    grid-template-columns: minmax(0, 1fr) minmax(0, 1.5fr) minmax(0, 1fr);
                    gap: 12px;
                    align-items: stretch;
                }

                .cp-box {
                    direction: rtl;
                    min-width: 0;
                    min-height: 150px;
                    padding: 14px;
                    border: 1px solid #e2e8f0;
                    border-radius: 14px;
                    background: #f8fafc;
                }

                .cp-title-box {
                    display: flex;
                    flex-direction: column;
                    align-items: flex-start;
                    gap: 8px;
                }

                .cp-title-box.state-approved { border-color: #86efac; background: #f0fdf4; }
                .cp-title-box.state-revision { border-color: #fde68a; background: #fffbeb; }

                .cp-index {
                    width: 28px;
                    height: 28px;
                    border-radius: 50%;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    background: #111827;
                    color: #ffffff;
                    font-size: 12px;
                    font-weight: 900;
                    flex-shrink: 0;
                }

                .cp-title-box strong {
                    color: #1e293b;
                    font-size: 14px;
                    font-weight: 900;
                    line-height: 1.6;
                    overflow-wrap: anywhere;
                }

                .cp-title-box small { color: #64748b; font-size: 11px; line-height: 1.6; overflow-wrap: anywhere; }

                .cp-state-row {
                    width: 100%;
                    margin-top: auto;
                    display: flex;
                    align-items: center;
                    flex-wrap: wrap;
                    gap: 6px;
                }

                .cp-state {
                    padding: 5px 9px;
                    border-radius: 999px;
                    font-size: 10px;
                    font-weight: 900;
                }

                .cp-state.waiting { background: #e2e8f0; color: #475569; }
                .cp-state.review { background: #dbeafe; color: #1d4ed8; }
                .cp-state.revision { background: #fef3c7; color: #92400e; }
                .cp-state.approved { background: #dcfce7; color: #166534; }

                .cp-design-box {
                    position: relative;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 10px;
                    background: #ffffff;
                    border-style: dashed;
                    overflow: hidden;
                }

                .cp-design-box.approved { border: 2px solid #22c55e; border-style: solid; }

                .cp-approved-mark {
                    position: absolute;
                    top: 10px;
                    left: 10px;
                    z-index: 2;
                    width: 34px;
                    height: 34px;
                    border-radius: 50%;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: #16a34a;
                    color: #ffffff;
                    font-size: 19px;
                    font-weight: 900;
                    box-shadow: 0 4px 12px rgba(22, 163, 74, 0.4);
                }

                .cp-image-link { display: block; width: 100%; }

                .cp-image-link img {
                    display: block;
                    width: 100%;
                    max-height: 260px;
                    object-fit: contain;
                    border-radius: 9px;
                }

                .cp-file-link {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 6px;
                    max-width: 100%;
                    padding: 14px;
                    text-align: center;
                    text-decoration: none;
                    color: #334155;
                }

                .cp-file-link > span { font-size: 30px; }
                .cp-file-link strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
                .cp-file-link small { color: #1d4ed8; font-size: 11px; font-weight: 800; }
                .cp-file-link:hover small { text-decoration: underline; }

                .cp-design-empty {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 7px;
                    color: #94a3b8;
                    text-align: center;
                }

                .cp-design-empty span { font-size: 28px; opacity: 0.7; }
                .cp-design-empty small { font-size: 11px; line-height: 1.6; }

                .cp-actions-box { display: flex; flex-direction: column; gap: 10px; }

                .cp-buttons { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

                .cp-done,
                .cp-edit {
                    min-height: 40px;
                    border-radius: 10px;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 900;
                    cursor: pointer;
                    direction: ltr;
                }

                .cp-done { border: none; background: #16a34a; color: #ffffff; }
                .cp-done.is-done { background: #15803d; }
                .cp-edit { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }

                .cp-done:hover:not(:disabled) { background: #15803d; }
                .cp-edit:hover:not(:disabled) { background: #f1f5f9; }

                .cp-done:disabled,
                .cp-edit:disabled { opacity: 0.45; cursor: not-allowed; }

                .cp-edit-box { display: flex; flex-direction: column; gap: 7px; }

                .cp-edit-box textarea {
                    width: 100%;
                    padding: 9px 10px;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #1e293b;
                    font-family: inherit;
                    font-size: 12px;
                    line-height: 1.7;
                    resize: vertical;
                    outline: none;
                }

                .cp-edit-box textarea:focus { border-color: #64748b; }

                .cp-send {
                    min-height: 36px;
                    border: none;
                    border-radius: 9px;
                    background: #111827;
                    color: #ffffff;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .cp-send:disabled { opacity: 0.5; cursor: not-allowed; }

                .cp-comment {
                    padding: 10px 11px;
                    border: 1px solid #fde68a;
                    border-radius: 10px;
                    background: #fffbeb;
                }

                .cp-comment span {
                    display: block;
                    margin-bottom: 4px;
                    color: #92400e;
                    font-size: 10px;
                    font-weight: 900;
                }

                .cp-comment p {
                    margin: 0;
                    color: #78350f;
                    font-size: 12px;
                    line-height: 1.7;
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                }

                /* Start Render */

                .cp-start-render {
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    gap: 8px;
                    margin-top: 22px;
                    padding-top: 20px;
                    border-top: 1px solid #e2e8f0;
                }

                .start-render-button {
                    min-width: 200px;
                    min-height: 48px;
                    padding: 0 28px;
                    border: none;
                    border-radius: 12px;
                    background: #111827;
                    color: #ffffff;
                    font-family: inherit;
                    font-size: 14px;
                    font-weight: 900;
                    letter-spacing: 0.3px;
                    cursor: pointer;
                    direction: ltr;
                    transition: all 0.2s ease;
                }

                .start-render-button:hover:not(:disabled) { background: #000000; transform: translateY(-1px); }
                .start-render-button.started { background: #16a34a; }
                .start-render-button:disabled { opacity: 0.5; cursor: not-allowed; }
                .start-render-button.started:disabled { opacity: 1; cursor: default; }

                /* =============================================
                   Files
                ============================================= */

                .files-card { margin-top: 22px; padding: 23px; }

                .section-title-block { margin-bottom: 17px; }
                .section-title-block h2 { margin: 0 0 5px; font-size: 19px; font-weight: 900; }

                .files-grid {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 14px;
                }

                .file-field {
                    min-width: 0;
                    padding: 15px;
                    border: 1px solid #e2e8f0;
                    border-radius: 14px;
                    background: #f8fafc;
                }

                .file-field-head { display: flex; align-items: center; gap: 12px; margin-bottom: 13px; }

                .file-field-head > div:nth-child(2) { flex: 1; min-width: 0; }

                .file-icon {
                    width: 43px;
                    height: 43px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 11px;
                    background: #ede9fe;
                    font-size: 19px;
                    flex-shrink: 0;
                }

                .file-icon.presentation-file { background: #dbeafe; }

                .file-field-head span {
                    display: block;
                    margin-bottom: 3px;
                    color: #94a3b8;
                    font-size: 10px;
                    font-weight: 800;
                    direction: ltr;
                    text-align: right;
                }

                .file-field-head strong { display: block; color: #334155; font-size: 13px; }

                .file-field-body { display: flex; flex-direction: column; gap: 10px; }

                .file-preview {
                    display: block;
                    border: 1px solid #e2e8f0;
                    border-radius: 11px;
                    background: #ffffff;
                    overflow: hidden;
                }

                .file-preview img {
                    display: block;
                    width: 100%;
                    max-height: 240px;
                    object-fit: contain;
                }

                .file-open {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    min-height: 44px;
                    padding: 0 14px;
                    border-radius: 10px;
                    background: #111827;
                    color: #ffffff;
                    text-decoration: none;
                    font-size: 12px;
                    font-weight: 800;
                }

                .file-open span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
                .file-open:hover { background: #000000; }
                .file-open b { font-size: 15px; flex-shrink: 0; }

                .file-empty {
                    padding: 22px 14px;
                    border: 1px dashed #cbd5e1;
                    border-radius: 11px;
                    background: #ffffff;
                    color: #94a3b8;
                    font-size: 11px;
                    line-height: 1.8;
                    text-align: center;
                }

                /* Responsive */

                @media (max-width: 950px) {
                    .details-grid { grid-template-columns: 1fr; }

                    .side-column {
                        display: grid;
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 800px) {
                    .cp-row { grid-template-columns: 1fr; }
                    .cp-box { min-height: 0; }
                    .cp-design-box { min-height: 130px; }
                }

                @media (max-width: 700px) {
                    .details-container {
                        width: min(calc(100% - 24px), 1250px);
                        padding-top: 90px;
                    }

                    .details-header { flex-direction: column; }
                    .title-row h1 { font-size: 24px; }

                    .details-content,
                    .project-form,
                    .files-grid,
                    .form-row,
                    .side-column { grid-template-columns: 1fr; }

                    .form-group.full-width,
                    .form-actions { grid-column: auto; }

                    .form-actions { flex-direction: column; }

                    .cancel-button,
                    .save-button { width: 100%; }
                }

                @media (max-width: 450px) {
                    .main-card,
                    .files-card,
                    .cp-card,
                    .side-card { padding: 17px; }

                    .card-header { flex-wrap: wrap; }
                    .start-render-button { width: 100%; }
                }

            `}</style>

        </div>
    );
};

export default AccountManagerProjectDetails;