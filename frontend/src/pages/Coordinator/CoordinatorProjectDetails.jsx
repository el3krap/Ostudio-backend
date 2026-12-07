// frontend/src/pages/Coordinator/CoordinatorProjectDetails.jsx

import React, {
    useCallback,
    useEffect,
    useState
} from 'react';

import {
    useNavigate,
    useParams
} from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    getProject,
    updateProject,
    updateProjectStatus
} from '../../services/coordinatorService';

import {
    createCheckpoint,
    reviewCheckpoint,
    startRender,
    finishProject
} from '../../services/workflowService';

/* =========================================================
   Helpers
========================================================= */

function getProjectId(project) {
    if (!project) return null;

    return project._id || project.mongoId || project.id || null;
}

function getAssignedName(value, fallback) {
    if (!value) return fallback;

    if (typeof value === 'object') {
        return value.name || value.displayName || value.email || fallback;
    }

    return value;
}

function formatDate(date) {
    if (!date) return 'غير محدد';

    try {
        return new Date(date).toLocaleDateString('ar-EG', {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        });
    } catch {
        return 'غير محدد';
    }
}

function normalizeStatus(status) {
    if (status === 'completed' || status === 'complete' || status === 'done') {
        return 'completed';
    }

    return 'in-progress';
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

function isImageFile(url, name) {
    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

/**
 * يفصل رابط ملف الـ Brief عن نصه.
 * الرابط قد يكون محفوظًا في briefFileUrl أو داخل brief نفسه.
 */
function getBriefInfo(project) {
    const brief = String(project?.brief || '').trim();

    const url =
        project?.briefFileUrl ||
        (isUrl(brief) ? brief : '');

    const text = isUrl(brief)
        ? ''
        : (brief || (isUrl(project?.briefName) ? '' : project?.briefName) || '');

    return { url, text };
}

function getCheckpointId(checkpoint) {
    return (
        checkpoint?._id ||
        checkpoint?.id ||
        checkpoint?.checkpointId ||
        null
    );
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
    approved: 'معتمدة ✓',
    revision: 'تعديل مطلوب',
    review: 'بانتظار مراجعتك',
    waiting: 'بانتظار المصمم'
};

/* =========================================================
   Component
========================================================= */

export default function CoordinatorProjectDetails() {
    const navigate = useNavigate();

    const { projectId } = useParams();

    const [user, setUser] = useState(null);
    const [project, setProject] = useState(null);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [statusLoading, setStatusLoading] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    /* Checkpoints */

    const [showAddCheckpoint, setShowAddCheckpoint] = useState(false);
    const [newCheckpointTitle, setNewCheckpointTitle] = useState('');
    const [checkpointBusy, setCheckpointBusy] = useState('');
    const [revisionDrafts, setRevisionDrafts] = useState({});
    const [openEditId, setOpenEditId] = useState(null);

    /* Project edit */

    const [isEditing, setIsEditing] = useState(false);

    const [form, setForm] = useState({
        projectName: '',
        brief: '',
        description: '',
        startDate: '',
        deadline: '',
        managerNotes: '',
        coordinatorNotes: ''
    });

    /* =====================================================
       Load Current User
    ===================================================== */

    const loadCurrentUser = useCallback(async () => {
        const currentUser = await getCurrentUser();

        if (!currentUser || currentUser.role !== 'coordinator') {
            navigate('/login', { replace: true });
            return null;
        }

        setUser(currentUser);

        return currentUser;
    }, [navigate]);

    /* =====================================================
       Fill Form
    ===================================================== */

    const fillForm = useCallback((data) => {
        if (!data) return;

        setForm({
            projectName: data.projectName || data.name || '',
            brief: data.brief || data.briefName || '',
            description: data.description || '',
            startDate: data.startDate ? String(data.startDate).slice(0, 10) : '',
            deadline: data.deadline ? String(data.deadline).slice(0, 10) : '',
            managerNotes: data.managerNotes || '',
            coordinatorNotes: data.coordinatorNotes || ''
        });
    }, []);

    /* =====================================================
       Load Project
    ===================================================== */

    const loadProject = useCallback(async () => {
        if (!projectId) {
            throw new Error('معرف المشروع غير موجود.');
        }

        const result = await getProject(projectId);

        const data = result?.project || result?.data || result;

        if (!data) {
            throw new Error('لم يتم العثور على المشروع.');
        }

        setProject(data);
        fillForm(data);

        return data;
    }, [projectId, fillForm]);

    /* =====================================================
       Initial Load
    ===================================================== */

    useEffect(() => {
        let mounted = true;

        async function initialize() {
            try {
                setLoading(true);
                setError('');

                const currentUser = await loadCurrentUser();

                if (!mounted || !currentUser) return;

                await loadProject();
            } catch (err) {
                if (mounted) {
                    setError(err?.message || 'حدث خطأ أثناء تحميل المشروع.');
                }
            } finally {
                if (mounted) {
                    setLoading(false);
                }
            }
        }

        initialize();

        return () => {
            mounted = false;
        };
    }, [loadCurrentUser, loadProject]);

    /* =====================================================
       Form Change
    ===================================================== */

    const handleChange = (event) => {
        const { name, value } = event.target;

        setForm((previous) => ({
            ...previous,
            [name]: value
        }));
    };

    /* =====================================================
       Save Project
    ===================================================== */

    const handleSave = async (event) => {
        event.preventDefault();

        if (!form.projectName.trim()) {
            setError('اسم المشروع مطلوب.');
            return;
        }

        try {
            setSaving(true);
            setError('');
            setSuccess('');

            const updated = await updateProject(projectId, {
                projectName: form.projectName.trim(),
                brief: form.brief,
                // لا نكتب رابط الملف فوق اسم الـ Brief
                briefName: isUrl(form.brief)
                    ? (project?.briefName || '')
                    : form.brief,
                description: form.description,
                startDate: form.startDate || null,
                deadline: form.deadline || null,
                managerNotes: form.managerNotes,
                coordinatorNotes: form.coordinatorNotes
            });

            const updatedProject = updated?.project || updated?.data || updated;

            if (updatedProject && typeof updatedProject === 'object') {
                setProject(updatedProject);
                fillForm(updatedProject);
            } else {
                await loadProject();
            }

            setIsEditing(false);
            setSuccess('تم تحديث بيانات المشروع بنجاح.');
        } catch (err) {
            setError(err?.message || 'تعذر تحديث بيانات المشروع.');
        } finally {
            setSaving(false);
        }
    };

    /* =====================================================
       Change Status
    ===================================================== */

    const handleStatusChange = async (status) => {
        try {
            setStatusLoading(true);
            setError('');
            setSuccess('');

            const result = status === 'completed'
                ? await finishProject(projectId)
                : await updateProjectStatus(projectId, status);

            const updated = result?.project || result?.data || result;

            if (
                updated &&
                typeof updated === 'object' &&
                (updated.status || updated.projectName)
            ) {
                setProject(updated);
                fillForm(updated);
            } else {
                await loadProject();
            }

            setSuccess(
                status === 'completed'
                    ? 'تم تحديد المشروع كمكتمل.'
                    : 'تم إعادة المشروع إلى حالة قيد التنفيذ.'
            );
        } catch (err) {
            setError(err?.message || 'تعذر تحديث حالة المشروع.');
        } finally {
            setStatusLoading(false);
        }
    };

    /* =====================================================
       Checkpoints
    ===================================================== */

    const refreshProjectFromResponse = (response) => {
        const updated =
            response?.project ||
            response?.data?.project ||
            response?.data ||
            response;

        if (
            updated &&
            typeof updated === 'object' &&
            (updated._id || updated.projectName)
        ) {
            setProject(updated);
            fillForm(updated);
        } else {
            loadProject();
        }
    };

    const handleCreateCheckpoint = async (event) => {
        event.preventDefault();

        const title = newCheckpointTitle.trim();

        if (!title) return;

        try {
            setCheckpointBusy('create');
            setError('');
            setSuccess('');

            const response = await createCheckpoint(projectId, {
                title,
                description: ''
            });

            refreshProjectFromResponse(response);

            setNewCheckpointTitle('');
            setShowAddCheckpoint(false);
            setSuccess('تمت إضافة الـ Checkpoint وإرسال إشعار للمصمم.');
        } catch (err) {
            setError(err?.message || 'تعذر إضافة الـ Checkpoint.');
        } finally {
            setCheckpointBusy('');
        }
    };

    const handleCheckpointReview = async (checkpoint, action) => {
        const id = getCheckpointId(checkpoint);

        if (!id) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        const revisionNote = (revisionDrafts[id] || '').trim();

        if (action === 'request_revision' && !revisionNote) {
            setError('اكتب التعليق (التعديل المطلوب) قبل الإرسال.');
            return;
        }

        try {
            setCheckpointBusy(String(id));
            setError('');
            setSuccess('');

            const response = await reviewCheckpoint(
                projectId,
                id,
                action,
                revisionNote
            );

            refreshProjectFromResponse(response);

            if (action === 'request_revision') {
                setOpenEditId(null);
                setRevisionDrafts((previous) => ({ ...previous, [id]: '' }));
            }

            setSuccess(
                action === 'approve'
                    ? 'تم اعتماد التصميم.'
                    : 'تم إرسال التعليق للمصمم.'
            );
        } catch (err) {
            setError(err?.message || 'تعذرت مراجعة الـ Checkpoint.');
        } finally {
            setCheckpointBusy('');
        }
    };

    const handleStartRender = async () => {
        try {
            setCheckpointBusy('start-render');
            setError('');
            setSuccess('');

            const response = await startRender(projectId);

            refreshProjectFromResponse(response);

            setSuccess('تم بدء مرحلة الـ Render، وسيظهر للمصمم أن يبدأ العمل.');
        } catch (err) {
            setError(
                err?.message ||
                'لا يمكن بدء الـ Render قبل اعتماد جميع الـ Checkpoints.'
            );
        } finally {
            setCheckpointBusy('');
        }
    };

    /* =====================================================
       Logout / Navigation
    ===================================================== */

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch {
            // Ignore logout errors.
        }

        navigate('/login', { replace: true });
    };

    const handleBack = () => {
        navigate('/coordinator/dashboard');
    };

    const openAssignments = () => {
        navigate(`/coordinator/projects/${projectId}/assignments`);
    };

    /* =====================================================
       Loading
    ===================================================== */

    if (loading) {
        return (
            <Loading fullScreen message="جاري تحميل تفاصيل المشروع..." />
        );
    }

    /* =====================================================
       No Project
    ===================================================== */

    if (!project) {
        return (
            <div className="project-details-page">

                <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

                <main className="empty-project">

                    <div className="empty-icon">📂</div>

                    <h1>المشروع غير موجود</h1>

                    <p>تعذر العثور على بيانات المشروع المطلوب.</p>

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

    /* =====================================================
       Derived Data
    ===================================================== */

    const currentStatus = normalizeStatus(project.status);

    const assignedDesigner = getAssignedName(
        project.assignedDesigner,
        project.assignedDesignerName || 'غير معيّن'
    );

    const assignedPresenter = getAssignedName(
        project.assignedPresenter,
        project.assignedPresenterName || 'غير معيّن'
    );

    const briefInfo = getBriefInfo(project);

    const checkpoints = Array.isArray(project.checkpoints)
        ? project.checkpoints
        : [];

    const approvedCount = checkpoints.filter(isCheckpointApproved).length;

    const progress = checkpoints.length
        ? Math.round((approvedCount / checkpoints.length) * 100)
        : 0;

    const renderStarted = Boolean(project.isDoneAll);

    const canStartRender =
        !renderStarted &&
        checkpoints.length > 0 &&
        approvedCount === checkpoints.length &&
        !checkpointBusy;

    /* =====================================================
       Add-checkpoint form (shared by empty state and top bar)
    ===================================================== */

    const addCheckpointForm = (
        <form className="cp-add-form" onSubmit={handleCreateCheckpoint}>

            <input
                type="text"
                value={newCheckpointTitle}
                onChange={(event) => setNewCheckpointTitle(event.target.value)}
                placeholder="اكتب اسم الـ Checkpoint المطلوب..."
                autoFocus
                dir="auto"
                disabled={checkpointBusy === 'create'}
            />

            <button
                type="submit"
                className="cp-add-submit"
                disabled={
                    checkpointBusy === 'create' || !newCheckpointTitle.trim()
                }
            >
                {checkpointBusy === 'create' ? 'جاري الإضافة...' : 'إضافة'}
            </button>

            <button
                type="button"
                className="cp-add-cancel"
                onClick={() => {
                    setShowAddCheckpoint(false);
                    setNewCheckpointTitle('');
                }}
                disabled={checkpointBusy === 'create'}
            >
                إلغاء
            </button>

        </form>
    );

    /* =====================================================
       Render
    ===================================================== */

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
                                {project.projectName || project.name || 'مشروع بدون اسم'}
                            </h1>

                            <span className="project-id">
                                ID: {getProjectId(project) || '—'}
                            </span>

                        </div>

                    </div>

                    <div className="header-actions">

                        <button
                            type="button"
                            className="assignment-button"
                            onClick={openAssignments}
                        >
                            👥 إدارة التعيينات
                        </button>

                    </div>

                </section>

                {/* Alerts */}

                {error && (
                    <div className="alert error-alert">
                        <span>⚠️</span>
                        <span>{error}</span>
                        <button type="button" onClick={() => setError('')}>×</button>
                    </div>
                )}

                {success && (
                    <div className="alert success-alert">
                        <span>✓</span>
                        <span>{success}</span>
                        <button type="button" onClick={() => setSuccess('')}>×</button>
                    </div>
                )}

                {/* Main Grid */}

                <div className="details-grid">

                    {/* Main Details */}

                    <section className="main-card">

                        <div className="card-header">

                            <div>
                                <h2>بيانات المشروع</h2>

                                <p>
                                    تفاصيل المشروع الأساسية وملاحظات فريق الإدارة والتنسيق.
                                </p>
                            </div>

                            {!isEditing && (
                                <button
                                    type="button"
                                    className="edit-button"
                                    onClick={() => setIsEditing(true)}
                                >
                                    ✏️ تعديل
                                </button>
                            )}

                        </div>

                        {isEditing ? (
                            <form onSubmit={handleSave} className="project-form">

                                <div className="form-group full-width">
                                    <label>اسم المشروع</label>
                                    <input
                                        name="projectName"
                                        value={form.projectName}
                                        onChange={handleChange}
                                        placeholder="اسم المشروع"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>Brief (نص أو رابط)</label>
                                    <input
                                        name="brief"
                                        value={form.brief}
                                        onChange={handleChange}
                                        placeholder="Brief"
                                        dir="ltr"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>وصف المشروع</label>
                                    <textarea
                                        name="description"
                                        value={form.description}
                                        onChange={handleChange}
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
                                            value={form.startDate}
                                            onChange={handleChange}
                                            disabled={saving}
                                        />
                                    </div>

                                    <div className="form-group">
                                        <label>الموعد النهائي</label>
                                        <input
                                            type="date"
                                            name="deadline"
                                            value={form.deadline}
                                            onChange={handleChange}
                                            disabled={saving}
                                        />
                                    </div>

                                </div>

                                <div className="form-group full-width">
                                    <label>ملاحظات الـ Manager</label>
                                    <textarea
                                        name="managerNotes"
                                        value={form.managerNotes}
                                        onChange={handleChange}
                                        rows="4"
                                        placeholder="ملاحظات الـ Manager..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>ملاحظات الـ Coordinator</label>
                                    <textarea
                                        name="coordinatorNotes"
                                        value={form.coordinatorNotes}
                                        onChange={handleChange}
                                        rows="4"
                                        placeholder="ملاحظات التنسيق..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-actions">

                                    <button
                                        type="button"
                                        className="cancel-button"
                                        onClick={() => {
                                            fillForm(project);
                                            setIsEditing(false);
                                            setError('');
                                        }}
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
                                        {project.projectName || project.name || 'غير محدد'}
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
                                            dir="ltr"
                                            title={briefInfo.url}
                                        >
                                            {briefInfo.url}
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
                                    <strong>{formatDate(project.startDate)}</strong>
                                </div>

                                <div className="info-item">
                                    <span>الموعد النهائي</span>
                                    <strong>{formatDate(project.deadline)}</strong>
                                </div>

                                <div className="info-item full">
                                    <span>ملاحظات الـ Manager</span>
                                    <p>{project.managerNotes || 'لا توجد ملاحظات.'}</p>
                                </div>

                                <div className="info-item full">
                                    <span>ملاحظات الـ Coordinator</span>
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
                                    className={
                                        currentStatus === 'completed'
                                            ? 'big-status completed'
                                            : 'big-status progress'
                                    }
                                >
                                    {currentStatus === 'completed'
                                        ? '✓ مكتمل'
                                        : 'قيد التنفيذ'}
                                </span>
                            </div>

                            <div className="status-actions">

                                {currentStatus !== 'completed' && (
                                    <button
                                        type="button"
                                        className="complete-button"
                                        onClick={() => handleStatusChange('completed')}
                                        disabled={statusLoading}
                                    >
                                        {statusLoading ? 'جاري التحديث...' : 'Finished'}
                                    </button>
                                )}

                                {currentStatus === 'completed' && (
                                    <button
                                        type="button"
                                        className="reopen-button"
                                        onClick={() => handleStatusChange('in-progress')}
                                        disabled={statusLoading}
                                    >
                                        {statusLoading ? 'جاري التحديث...' : '↻ إعادة فتح المشروع'}
                                    </button>
                                )}

                            </div>

                        </section>

                        {/* Assignments */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>التعيينات</h2>

                                <button type="button" onClick={openAssignments}>
                                    إدارة
                                </button>
                            </div>

                            <div className="person-row">
                                <div className="person-icon designer">🎨</div>
                                <div>
                                    <span>مصمم المشروع</span>
                                    <strong>{assignedDesigner}</strong>
                                </div>
                            </div>

                            <div className="person-row">
                                <div className="person-icon presenter">🖥️</div>
                                <div>
                                    <span>مصمم العرض</span>
                                    <strong>{assignedPresenter}</strong>
                                </div>
                            </div>

                            <button
                                type="button"
                                className="full-assignment-button"
                                onClick={openAssignments}
                            >
                                فتح صفحة التعيينات
                            </button>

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
                            <p>
                                أضف مراحل العمل، راجع تصميم المصمم، ثم اعتمده أو اطلب تعديلًا.
                            </p>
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

                    {/* Empty state: empty field with a centered + */}

                    {checkpoints.length === 0 ? (

                        <div className="cp-empty">

                            {showAddCheckpoint ? (
                                addCheckpointForm
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        className="cp-plus big"
                                        onClick={() => setShowAddCheckpoint(true)}
                                        aria-label="إضافة Checkpoint"
                                    >
                                        +
                                    </button>

                                    <span>لا توجد Checkpoints. اضغط + لإضافة أول مرحلة.</span>
                                </>
                            )}

                        </div>

                    ) : (

                        <>
                            {/* + above the boxes to add more checkpoints */}

                            {!renderStarted && (
                                <div className="cp-add-bar">

                                    {showAddCheckpoint ? (
                                        addCheckpointForm
                                    ) : (
                                        <button
                                            type="button"
                                            className="cp-plus"
                                            onClick={() => setShowAddCheckpoint(true)}
                                            aria-label="إضافة Checkpoint جديدة"
                                            title="إضافة Checkpoint جديدة"
                                        >
                                            +
                                        </button>
                                    )}

                                </div>
                            )}

                            <div className="cp-list">

                                {checkpoints.map((checkpoint, index) => {

                                    const id = getCheckpointId(checkpoint);
                                    const file = getCheckpointFile(checkpoint);
                                    const state = getCheckpointState(checkpoint);
                                    const approved = state === 'approved';
                                    const busy = checkpointBusy === String(id);
                                    const canReview = Boolean(file.url) && !approved && !renderStarted;
                                    const editOpen = openEditId === id && id !== null;

                                    return (
                                        <div
                                            className="cp-row"
                                            key={id || `cp-${index}`}
                                        >

                                            {/* 1) Left: the checkpoint that was written */}

                                            <div className={`cp-box cp-title-box state-${state}`}>

                                                <span className="cp-index">{index + 1}</span>

                                                <strong dir="auto">
                                                    {checkpoint.title || `Checkpoint ${index + 1}`}
                                                </strong>

                                                {checkpoint.description && (
                                                    <small dir="auto">{checkpoint.description}</small>
                                                )}

                                                <span className={`cp-state ${state}`}>
                                                    {CHECKPOINT_STATE_LABELS[state]}
                                                </span>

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
                                                                alt={checkpoint.title || 'التصميم'}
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
                                                        disabled={!canReview || busy}
                                                        onClick={() => handleCheckpointReview(checkpoint, 'approve')}
                                                    >
                                                        {approved ? 'Done ✓' : 'Done'}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        className="cp-edit"
                                                        disabled={!canReview || busy}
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
                                                            value={revisionDrafts[id] || ''}
                                                            onChange={(event) =>
                                                                setRevisionDrafts((previous) => ({
                                                                    ...previous,
                                                                    [id]: event.target.value
                                                                }))
                                                            }
                                                            disabled={busy}
                                                        />

                                                        <button
                                                            type="button"
                                                            className="cp-send"
                                                            disabled={busy || !(revisionDrafts[id] || '').trim()}
                                                            onClick={() =>
                                                                handleCheckpointReview(checkpoint, 'request_revision')
                                                            }
                                                        >
                                                            {busy ? 'جاري الإرسال...' : 'إرسال التعليق'}
                                                        </button>

                                                    </div>
                                                )}

                                                {checkpoint.revisionNote && !approved && (
                                                    <div className="cp-comment">
                                                        <span>تعليق المنسق للمصمم</span>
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
                                    disabled={!canStartRender}
                                    onClick={handleStartRender}
                                >
                                    {checkpointBusy === 'start-render'
                                        ? 'جاري البدء...'
                                        : renderStarted
                                            ? 'Render Started ✓'
                                            : 'Start Render'}
                                </button>

                                {!renderStarted && (
                                    <small>
                                        {approvedCount === checkpoints.length
                                            ? 'كل الـ Checkpoints معتمدة. ابدأ الـ Render ليظهر للمصمم.'
                                            : 'اعتمد كل الـ Checkpoints (Done) لتفعيل Start Render.'}
                                    </small>
                                )}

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
                        <p>الملفات التي يرفعها المصممون للـ Render والعرض التقديمي.</p>
                    </div>

                    <div className="files-grid">

                        {/* Render */}

                        <div className="file-field">

                            <div className="file-field-head">
                                <div className="file-icon">🎬</div>
                                <div>
                                    <span>Render</span>
                                    <strong>الملف النهائي للـ Render</strong>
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
                                            : 'لم يبدأ الـ Render بعد. اضغط Start Render بعد اعتماد الـ Checkpoints.'}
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
                                    <strong>ملف العرض التقديمي</strong>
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
                                        في انتظار رفع مصمم العرض التقديمي للملف.
                                    </div>
                                )}

                            </div>

                        </div>

                    </div>

                </section>

            </main>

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
                    color: #64748b;
                    padding: 4px 0;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 800;
                }

                .back-button:hover { color: #111827; }

                .back-button span:last-child { font-size: 17px; line-height: 1; }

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

                .eyebrow {
                    display: block;
                    color: #94a3b8;
                    font-size: 9px;
                    font-weight: 900;
                    letter-spacing: 1.8px;
                    direction: ltr;
                    margin-bottom: 4px;
                }

                .title-row h1 {
                    margin: 0 0 4px;
                    font-size: 29px;
                    font-weight: 900;
                    letter-spacing: -0.5px;
                }

                .project-id {
                    direction: ltr;
                    display: block;
                    color: #94a3b8;
                    font-family: monospace;
                    font-size: 10px;
                }

                .header-actions { display: flex; align-items: center; gap: 10px; }

                .assignment-button {
                    min-height: 43px;
                    padding: 0 15px;
                    border: none;
                    border-radius: 11px;
                    background: #111827;
                    color: #ffffff;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    cursor: pointer;
                    transition: all 0.2s ease;
                }

                .assignment-button:hover { background: #000000; transform: translateY(-1px); }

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
                .success-alert { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }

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

                .card-header p { margin: 0; color: #64748b; font-size: 12px; line-height: 1.7; }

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
                    text-align: left;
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

                .side-card-header button {
                    border: none;
                    background: transparent;
                    color: #475569;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                }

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
                .reopen-button { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }
                .status-actions button:disabled { opacity: 0.55; cursor: not-allowed; }

                .person-row { display: flex; align-items: center; gap: 11px; padding: 11px 0; }
                .person-row + .person-row { border-top: 1px solid #e2e8f0; }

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

                .person-row span {
                    display: block;
                    margin-bottom: 3px;
                    color: #94a3b8;
                    font-size: 9px;
                    font-weight: 700;
                }

                .person-row strong {
                    display: block;
                    color: #334155;
                    font-size: 12px;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    max-width: 210px;
                }

                .full-assignment-button {
                    width: 100%;
                    min-height: 39px;
                    margin-top: 10px;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #334155;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .full-assignment-button:hover { background: #f8fafc; }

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
                .cp-card-header p { margin: 0; color: #64748b; font-size: 12px; }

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

                /* Empty field with a centered + */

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

                .cp-plus {
                    width: 40px;
                    height: 40px;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    border: none;
                    border-radius: 50%;
                    background: #111827;
                    color: #ffffff;
                    font-size: 24px;
                    line-height: 1;
                    cursor: pointer;
                    transition: transform 0.2s ease, background 0.2s ease;
                }

                .cp-plus.big { width: 56px; height: 56px; font-size: 32px; }

                .cp-plus:hover { background: #334155; transform: scale(1.06); }

                .cp-add-bar {
                    display: flex;
                    justify-content: center;
                    margin-bottom: 16px;
                }

                .cp-add-form {
                    width: min(560px, 100%);
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }

                .cp-add-form input {
                    flex: 1;
                    min-width: 0;
                    min-height: 44px;
                    padding: 0 13px;
                    border: 1px solid #cbd5e1;
                    border-radius: 11px;
                    background: #ffffff;
                    color: #1e293b;
                    font-family: inherit;
                    font-size: 13px;
                    outline: none;
                }

                .cp-add-form input:focus {
                    border-color: #64748b;
                    box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.1);
                }

                .cp-add-submit,
                .cp-add-cancel {
                    min-height: 44px;
                    padding: 0 15px;
                    border-radius: 11px;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    cursor: pointer;
                    white-space: nowrap;
                }

                .cp-add-submit { border: none; background: #111827; color: #ffffff; }
                .cp-add-cancel { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }

                .cp-add-submit:disabled,
                .cp-add-cancel:disabled { opacity: 0.55; cursor: not-allowed; }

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

                .cp-state {
                    margin-top: auto;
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

                .cp-start-render small { color: #94a3b8; font-size: 11px; text-align: center; }

                /* =============================================
                   Files
                ============================================= */

                .files-card { margin-top: 22px; padding: 23px; }

                .section-title-block { margin-bottom: 17px; }
                .section-title-block h2 { margin: 0 0 5px; font-size: 19px; font-weight: 900; }
                .section-title-block p { margin: 0; color: #64748b; font-size: 12px; }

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
                    .header-actions { width: 100%; }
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

                    .cp-add-form { flex-wrap: wrap; }
                    .cp-add-form input { flex-basis: 100%; }
                }

                @media (max-width: 450px) {
                    .main-card,
                    .files-card,
                    .cp-card,
                    .side-card { padding: 17px; }

                    .header-actions { flex-direction: column; align-items: stretch; }
                    .assignment-button { width: 100%; }
                    .start-render-button { width: 100%; }
                }

            `}</style>

        </div>
    );
}
