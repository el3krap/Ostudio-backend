// frontend/src/pages/Manager/ManagerProjectDetails.jsx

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
    deleteProject,
    updateProjectStatus,
    getDesigners,
    assignDesigner,
    removeDesigner,
    assignPresenter,
    removePresenter
} from '../../services/managerService';

import {
    createCheckpoint,
    updateCheckpoint,
    deleteCheckpoint,
    reviewCheckpoint,
    startRender,
    finishProject
} from '../../services/workflowService';

/* =========================================================
   Constants
========================================================= */

// رسالة النجاح: تظهر في منتصف الشاشة ثانية واحدة ثم تختفي تدريجيًا خلال ثانية
const SUCCESS_VISIBLE_MS = 1000;
const SUCCESS_FADE_MS = 1000;

/* =========================================================
   Helpers
========================================================= */

function getId(item) {
    if (!item) return '';

    return item._id || item.id || item.mongoId || '';
}

function getUserName(user) {
    if (!user) return 'Not Found';

    return user.name || user.displayName || user.email || 'مستخدم';
}

function formatDate(date) {
    if (!date) return 'غير محدد';

    try {
        const parsed = new Date(date);

        if (Number.isNaN(parsed.getTime())) return String(date);

        return parsed.toLocaleDateString('ar-EG', {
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

    if (status === 'pending') {
        return 'pending';
    }

    return 'in-progress';
}

function getStatusLabel(status) {
    const normalized = normalizeStatus(status);

    if (normalized === 'completed') return '✓ مكتمل';
    if (normalized === 'pending') return '⏳ معلق';

    return 'جاري التجهيز';
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

function isImageFile(url, name) {
    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

/** يستخرج اسم الملف من الرابط (ويشيل الرقم الزمني اللي قبل الاسم). */
function getFileNameFromUrl(url) {
    try {
        const clean = String(url || '').split('?')[0].split('#')[0];
        const last = clean.substring(clean.lastIndexOf('/') + 1);

        return decodeURIComponent(last).replace(/^\d{10,}-/, '');
    } catch {
        return '';
    }
}

/**
 * يفصل رابط ملف الـ Brief عن نصه، ويرجّع اسم الملف للعرض.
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

    const savedName =
        project?.briefName && !isUrl(project.briefName)
            ? project.briefName
            : '';

    const name = url
        ? (savedName || getFileNameFromUrl(url) || 'فتح الملف')
        : '';

    return { url, text, name };
}

function getDesignerId(project) {
    return (
        project?.assignedDesigner?._id ||
        project?.assignedDesigner?.id ||
        project?.assignedDesignerId ||
        ''
    );
}

function getPresenterId(project) {
    return (
        project?.assignedPresenter?._id ||
        project?.assignedPresenter?.id ||
        project?.assignedPresenterId ||
        ''
    );
}

function getDesignerName(project) {
    return (
        project?.assignedDesigner?.name ||
        project?.assignedDesigner?.displayName ||
        project?.assignedDesignerName ||
        project?.assignedDesigner?.email ||
        'Not Found'
    );
}

function getPresenterName(project) {
    return (
        project?.assignedPresenter?.name ||
        project?.assignedPresenter?.displayName ||
        project?.assignedPresenterName ||
        project?.assignedPresenter?.email ||
        'Not Found'
    );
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
    approved: 'Done ✓',
    revision: 'تعديل مطلوب',
    review: 'بانتظار مراجعتك',
    waiting: 'بانتظار المصمم'
};

/* =========================================================
   Component
========================================================= */

export default function ManagerProjectDetails() {
    const navigate = useNavigate();

    const { projectId } = useParams();

    const [user, setUser] = useState(null);
    const [project, setProject] = useState(null);
    const [designers, setDesigners] = useState([]);

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [assigning, setAssigning] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [successFading, setSuccessFading] = useState(false);

    const [isEditing, setIsEditing] = useState(false);

    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [showDesignerModal, setShowDesignerModal] = useState(false);
    const [showPresenterModal, setShowPresenterModal] = useState(false);

    const [selectedDesigner, setSelectedDesigner] = useState('');
    const [selectedPresenter, setSelectedPresenter] = useState('');

    /* Checkpoints */

    const [showAddCheckpoint, setShowAddCheckpoint] = useState(false);
    const [newCheckpointTitle, setNewCheckpointTitle] = useState('');
    const [checkpointBusy, setCheckpointBusy] = useState('');
    const [revisionDrafts, setRevisionDrafts] = useState({});
    const [openEditId, setOpenEditId] = useState(null);

    /* Checkpoint title edit / delete */

    const [editingCpId, setEditingCpId] = useState(null);
    const [editingCpTitle, setEditingCpTitle] = useState('');
    const [cpSaving, setCpSaving] = useState(false);
    const [cpToDelete, setCpToDelete] = useState(null);
    const [cpDeleting, setCpDeleting] = useState(false);

    const [form, setForm] = useState({
        projectName: '',
        brief: '',
        briefName: '',
        description: '',
        startDate: '',
        deadline: '',
        managerNotes: '',
        coordinatorNotes: '',
        renderFileLink: '',
        renderFileName: '',
        renderStatus: '',
        presentationFileLink: '',
        presentationFileName: '',
        presenterNote: '',
        status: 'in-progress'
    });

    /* =====================================================
       Authentication
    ===================================================== */

    const verifyUser = useCallback(async () => {
        const currentUser = await getCurrentUser();

        if (!currentUser || currentUser.role !== 'manager') {
            navigate('/login', { replace: true });
            return null;
        }

        setUser(currentUser);

        return currentUser;
    }, [navigate]);

    /* =====================================================
       Form Builder
    ===================================================== */

    const buildFormFromProject = useCallback((data) => {
        setForm({
            projectName: data?.projectName || data?.name || '',
            brief: data?.brief || '',
            briefName: data?.briefName || '',
            description: data?.description || '',
            startDate: data?.startDate ? String(data.startDate).slice(0, 10) : '',
            deadline: data?.deadline ? String(data.deadline).slice(0, 10) : '',
            managerNotes: data?.managerNotes || '',
            coordinatorNotes: data?.coordinatorNotes || '',
            renderFileLink: data?.renderFileLink || '',
            renderFileName: data?.renderFileName || '',
            renderStatus: data?.renderStatus || '',
            presentationFileLink: data?.presentationFileLink || '',
            presentationFileName: data?.presentationFileName || '',
            presenterNote: data?.presenterNote || '',
            status: data?.status || 'in-progress'
        });
    }, []);

    /* =====================================================
       Load Project
    ===================================================== */

    const loadProject = useCallback(
        async (showLoader = true) => {
            try {
                if (showLoader) {
                    setLoading(true);
                }

                setError('');

                const currentUser = await verifyUser();

                if (!currentUser) return;

                if (!projectId) {
                    throw new Error('معرف المشروع غير موجود.');
                }

                const result = await getProject(projectId);

                const data = result?.project || result?.data || result;

                if (!data) {
                    throw new Error('لم يتم العثور على المشروع.');
                }

                setProject(data);
                buildFormFromProject(data);
                setSelectedDesigner(getDesignerId(data));
                setSelectedPresenter(getPresenterId(data));
            } catch (err) {
                console.error('Load manager project error:', err);

                if (err?.status === 401 || err?.status === 403) {
                    navigate('/login', { replace: true });
                    return;
                }

                setError(err?.message || 'تعذر تحميل المشروع.');
            } finally {
                if (showLoader) {
                    setLoading(false);
                }
            }
        },
        [projectId, navigate, verifyUser, buildFormFromProject]
    );

    /* =====================================================
       Load Designers
    ===================================================== */

    const loadDesigners = useCallback(async () => {
        try {
            const result = await getDesigners();

            setDesigners(Array.isArray(result) ? result : []);
        } catch (err) {
            console.error('Load designers error:', err);
        }
    }, []);

    useEffect(() => {
        loadProject();
        loadDesigners();
    }, [loadProject, loadDesigners]);

    /* =====================================================
       Success Toast Timer
       - تظهر في منتصف الشاشة ثانية واحدة
       - بعدها تختفي تدريجيًا خلال ثانية واحدة
    ===================================================== */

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

    /* =====================================================
       Form
    ===================================================== */

    const handleChange = (event) => {
        const { name, value } = event.target;

        setForm((previous) => ({
            ...previous,
            [name]: value
        }));
    };

    const cancelEdit = () => {
        if (project) {
            buildFormFromProject(project);
        }

        setIsEditing(false);
        setError('');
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
                brief: form.brief.trim(),
                // لا نكتب رابط الملف فوق اسم الـ Brief
                briefName: isUrl(form.briefName)
                    ? (project?.briefName || '')
                    : form.briefName.trim(),
                description: form.description.trim(),
                startDate: form.startDate || null,
                deadline: form.deadline || null,
                managerNotes: form.managerNotes.trim(),
                coordinatorNotes: form.coordinatorNotes.trim(),
                renderFileLink: form.renderFileLink.trim(),
                renderFileName: form.renderFileName.trim(),
                renderStatus: form.renderStatus,
                presentationFileLink: form.presentationFileLink.trim(),
                presentationFileName: form.presentationFileName.trim(),
                presenterNote: form.presenterNote.trim()
            });

            const updatedProject = updated?.project || updated?.data || updated;

            if (updatedProject && typeof updatedProject === 'object') {
                setProject(updatedProject);
                buildFormFromProject(updatedProject);
            }

            setIsEditing(false);
            setSuccess('تم تحديث بيانات المشروع بنجاح.');

            await loadProject(false);
        } catch (err) {
            console.error('Update project error:', err);

            setError(err?.message || 'تعذر تحديث بيانات المشروع.');
        } finally {
            setSaving(false);
        }
    };

    /* =====================================================
       Status
    ===================================================== */

    const handleStatusChange = async (status) => {
        if (!projectId || !status) return;

        try {
            setSaving(true);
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
                buildFormFromProject(updated);
            }

            setSuccess(
                status === 'completed'
                    ? 'تم تحديد المشروع كمكتمل.'
                    : 'تم إعادة المشروع إلى حالة جاري التجهيز.'
            );

            await loadProject(false);
        } catch (err) {
            console.error('Status update error:', err);

            setError(err?.message || 'تعذر تحديث حالة المشروع.');
        } finally {
            setSaving(false);
        }
    };

    /* =====================================================
       Checkpoints (same permissions as the Coordinator)
    ===================================================== */

    const refreshProjectFromResponse = async (response) => {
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
            buildFormFromProject(updated);
        } else {
            try {
                await loadProject(false);
            } catch (err) {
                console.error('Refresh project error:', err);
            }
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

            await refreshProjectFromResponse(response);

            setNewCheckpointTitle('');
            setShowAddCheckpoint(false);
            setSuccess('تمت إضافة الـ Checkpoint وإرسال إشعار للمصمم.');
        } catch (err) {
            setError(err?.message || 'تعذر إضافة الـ Checkpoint.');
        } finally {
            setCheckpointBusy('');
        }
    };

    /* ---------- Edit checkpoint title ---------- */

    const startEditCheckpoint = (checkpoint) => {
        setEditingCpId(getCheckpointId(checkpoint));
        setEditingCpTitle(checkpoint?.title || '');
        setError('');
    };

    const cancelEditCheckpoint = () => {
        setEditingCpId(null);
        setEditingCpTitle('');
    };

    const handleUpdateCheckpoint = async (event, checkpoint) => {
        event.preventDefault();

        const id = getCheckpointId(checkpoint);
        const title = editingCpTitle.trim();

        if (!id) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        if (!title) {
            setError('اكتب اسم الـ Checkpoint.');
            return;
        }

        if (title === (checkpoint?.title || '')) {
            cancelEditCheckpoint();
            return;
        }

        try {
            setCpSaving(true);
            setError('');
            setSuccess('');

            await updateCheckpoint(projectId, id, { title });

            await loadProject(false);

            cancelEditCheckpoint();
            setSuccess('تم تعديل الـ Checkpoint.');
        } catch (err) {
            setError(err?.message || 'تعذر تعديل الـ Checkpoint.');
        } finally {
            setCpSaving(false);
        }
    };

    /* ---------- Delete checkpoint ---------- */

    const handleDeleteCheckpoint = async () => {
        const id = getCheckpointId(cpToDelete);

        if (!id) {
            setCpToDelete(null);
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        try {
            setCpDeleting(true);
            setError('');
            setSuccess('');

            await deleteCheckpoint(projectId, id);

            setCpToDelete(null);

            await loadProject(false);

            setSuccess('تم حذف الـ Checkpoint نهائيًا.');
        } catch (err) {
            setCpToDelete(null);
            setError(err?.message || 'تعذر حذف الـ Checkpoint.');
        } finally {
            setCpDeleting(false);
        }
    };

    /* ---------- Review ---------- */

    const handleCheckpointReview = async (checkpoint, action) => {
        const id = getCheckpointId(checkpoint);

        if (!id) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        const revisionNote =
            action === 'request_revision'
                ? (revisionDrafts[id] || '').trim()
                : '';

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

            await refreshProjectFromResponse(response);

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

            await refreshProjectFromResponse(response);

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
       Designer Assignment
    ===================================================== */

    const handleAssignDesigner = async () => {
        if (!selectedDesigner) {
            setError('اختر Designer أولاً.');
            return;
        }

        try {
            setAssigning(true);
            setError('');
            setSuccess('');

            await assignDesigner(projectId, selectedDesigner);

            setShowDesignerModal(false);
            setSuccess('تم تعيين الـ Designer للمشروع وإرسال الإشعار.');

            await loadProject(false);
        } catch (err) {
            console.error('Assign designer error:', err);

            setError(err?.message || 'تعذر تعيين الـ Designer.');
        } finally {
            setAssigning(false);
        }
    };

    const handleRemoveDesigner = async () => {
        try {
            setAssigning(true);
            setError('');
            setSuccess('');

            await removeDesigner(projectId);

            setSelectedDesigner('');
            setSuccess('تم إزالة Designer من المشروع.');

            await loadProject(false);
        } catch (err) {
            console.error('Remove designer error:', err);

            setError(err?.message || 'تعذر إزالة الـ Designer.');
        } finally {
            setAssigning(false);
        }
    };

    /* =====================================================
       Presenter Assignment
    ===================================================== */

    const handleAssignPresenter = async () => {
        if (!selectedPresenter) {
            setError('اختر Presentation Designer أولاً.');
            return;
        }

        try {
            setAssigning(true);
            setError('');
            setSuccess('');

            await assignPresenter(projectId, selectedPresenter);

            setShowPresenterModal(false);
            setSuccess('تم تعيين Presentation Designer وإرسال الإشعار.');

            await loadProject(false);
        } catch (err) {
            console.error('Assign presenter error:', err);

            setError(err?.message || 'تعذر تعيين Presentation Designer.');
        } finally {
            setAssigning(false);
        }
    };

    const handleRemovePresenter = async () => {
        try {
            setAssigning(true);
            setError('');
            setSuccess('');

            await removePresenter(projectId);

            setSelectedPresenter('');
            setSuccess('تم إزالة Presentation Designer.');

            await loadProject(false);
        } catch (err) {
            console.error('Remove presenter error:', err);

            setError(err?.message || 'تعذر إزالة Presentation Designer.');
        } finally {
            setAssigning(false);
        }
    };

    /* =====================================================
       Delete
    ===================================================== */

    const handleDelete = async () => {
        try {
            setDeleting(true);
            setError('');

            await deleteProject(projectId);

            navigate('/manager/dashboard', {
                replace: true,
                state: {
                    message: 'تم حذف المشروع بنجاح.'
                }
            });
        } catch (err) {
            console.error('Delete project error:', err);

            setError(err?.message || 'تعذر حذف المشروع.');

            setDeleting(false);
            setShowDeleteModal(false);
        }
    };

    /* =====================================================
       Logout / Navigation
    ===================================================== */

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (err) {
            console.error('Logout error:', err);
        } finally {
            navigate('/login', { replace: true });
        }
    };

    const handleBack = () => {
        navigate('/manager/dashboard');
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

    const designerAssigned = Boolean(getDesignerId(project));
    const presenterAssigned = Boolean(getPresenterId(project));

    /* =====================================================
       Designer options (shared by both modals)
    ===================================================== */

    const designerOptions = designers.map((designer) => {
        const id = getId(designer);

        return (
            <option key={id} value={id}>
                {getUserName(designer)}
                {designer.email ? ` — ${designer.email}` : ''}
            </option>
        );
    });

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
                                        onClick={() => {
                                            setError('');
                                            setSuccess('');
                                            setIsEditing(true);
                                        }}
                                    >
                                        ✏️ تعديل
                                    </button>
                                )}

                                <button
                                    type="button"
                                    className="delete-button"
                                    onClick={() => setShowDeleteModal(true)}
                                >
                                    حذف المشروع
                                </button>

                            </div>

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

                                <div className="form-group">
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

                                <div className="form-group">
                                    <label>Brief Name</label>
                                    <input
                                        name="briefName"
                                        value={form.briefName}
                                        onChange={handleChange}
                                        placeholder="Brief Name"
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
                                    <label>Manager's Notes</label>
                                    <textarea
                                        name="managerNotes"
                                        value={form.managerNotes}
                                        onChange={handleChange}
                                        rows="4"
                                        placeholder="Manager's Notes..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>Coordinator's Notes</label>
                                    <textarea
                                        name="coordinatorNotes"
                                        value={form.coordinatorNotes}
                                        onChange={handleChange}
                                        rows="4"
                                        placeholder="ملاحظات التنسيق..."
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Render Status</label>
                                    <input
                                        name="renderStatus"
                                        value={form.renderStatus}
                                        onChange={handleChange}
                                        dir="ltr"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Render File Name</label>
                                    <input
                                        name="renderFileName"
                                        value={form.renderFileName}
                                        onChange={handleChange}
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Render File Link</label>
                                    <input
                                        name="renderFileLink"
                                        value={form.renderFileLink}
                                        onChange={handleChange}
                                        dir="ltr"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Presentation File Name</label>
                                    <input
                                        name="presentationFileName"
                                        value={form.presentationFileName}
                                        onChange={handleChange}
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>Presentation File Link</label>
                                    <input
                                        name="presentationFileLink"
                                        value={form.presentationFileLink}
                                        onChange={handleChange}
                                        dir="ltr"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-group full-width">
                                    <label>Presenter Note</label>
                                    <textarea
                                        name="presenterNote"
                                        value={form.presenterNote}
                                        onChange={handleChange}
                                        rows="3"
                                        disabled={saving}
                                    />
                                </div>

                                <div className="form-actions">

                                    <button
                                        type="button"
                                        className="cancel-button"
                                        onClick={cancelEdit}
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
                                            dir="auto"
                                            title={briefInfo.name}
                                        >
                                            📎 {briefInfo.name}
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
                                    className={`big-status ${
                                        currentStatus === 'completed'
                                            ? 'completed'
                                            : currentStatus === 'pending'
                                                ? 'pending'
                                                : 'progress'
                                    }`}
                                >
                                    {getStatusLabel(currentStatus)}
                                </span>
                            </div>

                            <div className="status-actions">

                                {currentStatus !== 'completed' && (
                                    <button
                                        type="button"
                                        className="complete-button"
                                        onClick={() => handleStatusChange('completed')}
                                        disabled={saving}
                                    >
                                        {saving ? 'جاري التحديث...' : 'Finished'}
                                    </button>
                                )}

                                {currentStatus === 'completed' && (
                                    <button
                                        type="button"
                                        className="reopen-button"
                                        onClick={() => handleStatusChange('in-progress')}
                                        disabled={saving}
                                    >
                                        {saving ? 'جاري التحديث...' : 'إعادة فتح المشروع'}
                                    </button>
                                )}

                            </div>

                        </section>

                        {/* Assignments */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>التعيينات</h2>
                            </div>

                            <div className="person-row">
                                <div className="person-icon designer">🎨</div>

                                <div className="person-info">
                                    <span>Designer</span>
                                    <strong>{getDesignerName(project)}</strong>
                                </div>
                            </div>

                            <div className="assign-actions">

                                <button
                                    type="button"
                                    onClick={() => setShowDesignerModal(true)}
                                    disabled={assigning}
                                >
                                    {designerAssigned ? 'تغيير' : 'تعيين'}
                                </button>

                                {designerAssigned && (
                                    <button
                                        type="button"
                                        className="remove-assignment"
                                        onClick={handleRemoveDesigner}
                                        disabled={assigning}
                                    >
                                        إزالة
                                    </button>
                                )}

                            </div>

                            <div className="person-row">
                                <div className="person-icon presenter">🖥️</div>

                                <div className="person-info">
                                    <span>Presentation Designer</span>
                                    <strong>{getPresenterName(project)}</strong>
                                </div>
                            </div>

                            <div className="assign-actions">

                                <button
                                    type="button"
                                    onClick={() => setShowPresenterModal(true)}
                                    disabled={assigning}
                                >
                                    {presenterAssigned ? 'تغيير' : 'تعيين'}
                                </button>

                                {presenterAssigned && (
                                    <button
                                        type="button"
                                        className="remove-assignment"
                                        onClick={handleRemovePresenter}
                                        disabled={assigning}
                                    >
                                        إزالة
                                    </button>
                                )}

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
                            <p>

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
                                    const titleEditing = editingCpId === id && id !== null;

                                    return (
                                        <div
                                            className="cp-row"
                                            key={id || `cp-${index}`}
                                        >

                                            {/* 1) Left: the checkpoint that was written */}

                                            <div className={`cp-box cp-title-box state-${state}`}>

                                                <span className="cp-index">{index + 1}</span>

                                                {titleEditing ? (
                                                    <form
                                                        className="cp-title-edit"
                                                        onSubmit={(event) =>
                                                            handleUpdateCheckpoint(event, checkpoint)
                                                        }
                                                    >
                                                        <input
                                                            type="text"
                                                            value={editingCpTitle}
                                                            onChange={(event) =>
                                                                setEditingCpTitle(event.target.value)
                                                            }
                                                            dir="auto"
                                                            autoFocus
                                                            disabled={cpSaving}
                                                        />

                                                        <div className="cp-title-edit-actions">

                                                            <button
                                                                type="submit"
                                                                className="cp-mini save"
                                                                disabled={cpSaving || !editingCpTitle.trim()}
                                                            >
                                                                {cpSaving ? 'جاري الحفظ...' : 'حفظ'}
                                                            </button>

                                                            <button
                                                                type="button"
                                                                className="cp-mini edit"
                                                                onClick={cancelEditCheckpoint}
                                                                disabled={cpSaving}
                                                            >
                                                                إلغاء
                                                            </button>

                                                        </div>
                                                    </form>
                                                ) : (
                                                    <strong dir="auto">
                                                        {checkpoint.title || `Checkpoint ${index + 1}`}
                                                    </strong>
                                                )}

                                                {checkpoint.description && (
                                                    <small dir="auto">{checkpoint.description}</small>
                                                )}

                                                <div className="cp-state-row">

                                                    <span className={`cp-state ${state}`}>
                                                        {CHECKPOINT_STATE_LABELS[state]}
                                                    </span>

                                                    {!titleEditing && (
                                                        <>
                                                            <button
                                                                type="button"
                                                                className="cp-mini edit"
                                                                onClick={() => startEditCheckpoint(checkpoint)}
                                                                disabled={!id || cpSaving}
                                                            >
                                                                تعديل
                                                            </button>

                                                            <button
                                                                type="button"
                                                                className="cp-mini delete"
                                                                onClick={() => setCpToDelete(checkpoint)}
                                                                disabled={!id || cpSaving}
                                                            >
                                                                حذف
                                                            </button>
                                                        </>
                                                    )}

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
                                            ? ''
                                            : ''}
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
                        <p></p>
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
                                {project.renderStatus && (
                                    <em className="file-status">{project.renderStatus}</em>
                                )}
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
                                            : 'Not Found'}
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
                                {project.isPresentationApproved && (
                                    <em className="file-status ok">✓ معتمد</em>
                                )}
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
                                        Not Found
                                    </div>
                                )}

                                {project.presenterNote && (
                                    <div className="file-note">
                                        <span>Presenter Note</span>
                                        <p dir="auto">{project.presenterNote}</p>
                                    </div>
                                )}

                            </div>

                        </div>

                    </div>

                </section>

            </main>

            {/* =====================================================
                Success Toast: منتصف الشاشة وبيختفي تدريجيًا
            ===================================================== */}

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

            {/* =====================================================
                Designer Modal
            ===================================================== */}

            {showDesignerModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={() => {
                        if (!assigning) setShowDesignerModal(false);
                    }}
                >

                    <div
                        className="modal small-modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="modal-header">

                            <div>
                                <h2>تعيين Designer</h2>
                                <p>اختر المصمم المسؤول عن تنفيذ المشروع.</p>
                            </div>

                            <button
                                type="button"
                                disabled={assigning}
                                onClick={() => setShowDesignerModal(false)}
                            >
                                ×
                            </button>

                        </div>

                        <div className="form-group">

                            <label>Designer</label>

                            <select
                                value={selectedDesigner}
                                onChange={(event) => setSelectedDesigner(event.target.value)}
                            >
                                <option value="">اختر Designer</option>
                                {designerOptions}
                            </select>

                        </div>

                        <div className="modal-actions">

                            <button
                                type="button"
                                className="cancel-button"
                                disabled={assigning}
                                onClick={() => setShowDesignerModal(false)}
                            >
                                إلغاء
                            </button>

                            <button
                                type="button"
                                className="save-button"
                                disabled={assigning || !selectedDesigner}
                                onClick={handleAssignDesigner}
                            >
                                {assigning ? 'جاري التعيين...' : 'تعيين Designer'}
                            </button>

                        </div>

                    </div>

                </div>
            )}

            {/* =====================================================
                Presenter Modal
            ===================================================== */}

            {showPresenterModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={() => {
                        if (!assigning) setShowPresenterModal(false);
                    }}
                >

                    <div
                        className="modal small-modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="modal-header">

                            <div>
                                <h2>تعيين Presentation Designer</h2>
                                <p>يمكن أن يكون مختلفًا عن Project Designer.</p>
                            </div>

                            <button
                                type="button"
                                disabled={assigning}
                                onClick={() => setShowPresenterModal(false)}
                            >
                                ×
                            </button>

                        </div>

                        <div className="form-group">

                            <label>Presentation Designer</label>

                            <select
                                value={selectedPresenter}
                                onChange={(event) => setSelectedPresenter(event.target.value)}
                            >
                                <option value="">اختر Presentation Designer</option>
                                {designerOptions}
                            </select>

                        </div>

                        <div className="modal-actions">

                            <button
                                type="button"
                                className="cancel-button"
                                disabled={assigning}
                                onClick={() => setShowPresenterModal(false)}
                            >
                                إلغاء
                            </button>

                            <button
                                type="button"
                                className="save-button"
                                disabled={assigning || !selectedPresenter}
                                onClick={handleAssignPresenter}
                            >
                                {assigning ? 'جاري التعيين...' : 'تعيين Presentation Designer'}
                            </button>

                        </div>

                    </div>

                </div>
            )}

            {/* =====================================================
                Delete Project Modal
            ===================================================== */}

            {showDeleteModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={() => {
                        if (!deleting) setShowDeleteModal(false);
                    }}
                >

                    <div
                        className="modal delete-modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="delete-icon">Done</div>

                        <h2>حذف المشروع؟</h2>

                        <p>
                            سيتم حذف مشروع
                            <strong> {project.projectName} </strong>
                            نهائيًا. هذا الإجراء لا يمكن التراجع عنه.
                        </p>

                        <div className="modal-actions center">

                            <button
                                type="button"
                                className="cancel-button"
                                disabled={deleting}
                                onClick={() => setShowDeleteModal(false)}
                            >
                                إلغاء
                            </button>

                            <button
                                type="button"
                                className="danger-button"
                                disabled={deleting}
                                onClick={handleDelete}
                            >
                                {deleting ? 'جاري الحذف...' : 'نعم، حذف المشروع'}
                            </button>

                        </div>

                    </div>

                </div>
            )}

            {/* =====================================================
                Delete Checkpoint Confirm Modal
            ===================================================== */}

            {cpToDelete && (
                <div
                    className="modal-overlay"
                    onMouseDown={() => {
                        if (!cpDeleting) setCpToDelete(null);
                    }}
                >

                    <div
                        className="modal delete-modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <h2>هل تريد حذفها نهائيا؟</h2>

                        <p dir="auto">
                            {cpToDelete.title || 'Checkpoint'}
                        </p>

                        <div className="modal-actions center">

                            <button
                                type="button"
                                className="danger-button"
                                disabled={cpDeleting}
                                onClick={handleDeleteCheckpoint}
                            >
                                {cpDeleting ? 'جاري الحذف...' : 'نعم'}
                            </button>

                            <button
                                type="button"
                                className="cancel-button"
                                disabled={cpDeleting}
                                onClick={() => setCpToDelete(null)}
                            >
                                لا
                            </button>

                        </div>

                    </div>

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

                .delete-button {
                    min-height: 39px;
                    padding: 0 13px;
                    border: 1px solid #fecdd3;
                    border-radius: 10px;
                    background: #fff1f2;
                    color: #be123c;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    cursor: pointer;
                    transition: all 0.2s ease;
                }

                .delete-button:hover { background: #ffe4e6; transform: translateY(-1px); }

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

                .card-header p { margin: 0; color: #64748b; font-size: 12px; line-height: 1.7; }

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
                .form-group textarea,
                .form-group select {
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

                .form-group input,
                .form-group select { min-height: 44px; padding: 0 12px; }
                .form-group textarea { padding: 11px 12px; resize: vertical; line-height: 1.7; }

                .form-group input:focus,
                .form-group textarea:focus,
                .form-group select:focus {
                    border-color: #64748b;
                    box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.1);
                }

                .form-group input:disabled,
                .form-group textarea:disabled,
                .form-group select:disabled { background: #f8fafc; opacity: 0.7; }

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
                .save-button,
                .danger-button {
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
                .danger-button { border: none; background: #be123c; color: #ffffff; }

                .cancel-button:disabled,
                .save-button:disabled,
                .danger-button:disabled { opacity: 0.55; cursor: not-allowed; }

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
                .reopen-button { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }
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

                .assign-actions { display: flex; gap: 7px; }

                .assign-actions button {
                    flex: 1;
                    min-height: 37px;
                    border: 1px solid #cbd5e1;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #334155;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .assign-actions button:hover { background: #f8fafc; }

                .assign-actions .remove-assignment {
                    border-color: #fecdd3;
                    background: #fff1f2;
                    color: #be123c;
                }

                .assign-actions button:disabled { opacity: 0.55; cursor: not-allowed; }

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

                /* State pill + small edit / delete buttons beside it */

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

                .cp-mini {
                    min-height: 26px;
                    padding: 0 10px;
                    border-radius: 999px;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 900;
                    cursor: pointer;
                    transition: background 0.15s ease;
                }

                .cp-mini.edit { border: 1px solid #cbd5e1; background: #ffffff; color: #334155; }
                .cp-mini.edit:hover:not(:disabled) { background: #f1f5f9; }

                .cp-mini.delete { border: 1px solid #fecdd3; background: #fff1f2; color: #be123c; }
                .cp-mini.delete:hover:not(:disabled) { background: #ffe4e6; }

                .cp-mini.save { border: 1px solid #111827; background: #111827; color: #ffffff; }

                .cp-mini:disabled { opacity: 0.5; cursor: not-allowed; }

                /* Inline title edit */

                .cp-title-edit {
                    width: 100%;
                    display: flex;
                    flex-direction: column;
                    gap: 7px;
                }

                .cp-title-edit input {
                    width: 100%;
                    min-height: 38px;
                    padding: 0 10px;
                    border: 1px solid #cbd5e1;
                    border-radius: 9px;
                    background: #ffffff;
                    color: #1e293b;
                    font-family: inherit;
                    font-size: 13px;
                    outline: none;
                }

                .cp-title-edit input:focus {
                    border-color: #64748b;
                    box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.1);
                }

                .cp-title-edit-actions { display: flex; gap: 6px; }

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

                .file-status {
                    padding: 5px 10px;
                    border-radius: 999px;
                    background: #e2e8f0;
                    color: #475569;
                    font-size: 10px;
                    font-style: normal;
                    font-weight: 900;
                    white-space: nowrap;
                }

                .file-status.ok { background: #dcfce7; color: #166534; }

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

                .file-note {
                    padding: 11px 12px;
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    background: #ffffff;
                }

                .file-note span {
                    display: block;
                    margin-bottom: 4px;
                    color: #94a3b8;
                    font-size: 10px;
                    font-weight: 800;
                    direction: ltr;
                    text-align: right;
                }

                .file-note p {
                    margin: 0;
                    color: #475569;
                    font-size: 12px;
                    line-height: 1.8;
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                }

                /* =============================================
                   Modals
                ============================================= */

                .modal-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 9999;
                    background: rgba(15, 23, 42, 0.5);
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    padding: 20px;
                }

                .modal {
                    width: min(500px, 100%);
                    max-height: calc(100vh - 40px);
                    overflow-y: auto;
                    background: #ffffff;
                    border-radius: 18px;
                    padding: 22px;
                    box-shadow: 0 25px 70px rgba(15, 23, 42, 0.25);
                }

                .delete-modal { width: min(440px, 100%); text-align: center; }

                .modal-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 15px;
                    margin-bottom: 20px;
                }

                .modal-header h2 { margin: 0; color: #111827; font-size: 19px; font-weight: 900; }

                .modal-header p { margin: 5px 0 0; color: #64748b; font-size: 12px; }

                .modal-header > button {
                    width: 31px;
                    height: 31px;
                    border: 0;
                    border-radius: 8px;
                    background: #f1f5f9;
                    color: #64748b;
                    cursor: pointer;
                    font-size: 19px;
                }

                .modal-actions {
                    display: flex;
                    justify-content: flex-start;
                    gap: 8px;
                    margin-top: 20px;
                }

                .modal-actions.center { justify-content: center; }

                .delete-icon {
                    width: 58px;
                    height: 58px;
                    margin: 0 auto 13px;
                    border-radius: 17px;
                    background: #fff1f2;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 25px;
                }

                .delete-modal h2 { margin: 0; color: #111827; font-size: 19px; }

                .delete-modal p {
                    margin: 9px 0 0;
                    color: #64748b;
                    font-size: 12px;
                    line-height: 1.8;
                    overflow-wrap: anywhere;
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

                    .cp-add-form { flex-wrap: wrap; }
                    .cp-add-form input { flex-basis: 100%; }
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
}