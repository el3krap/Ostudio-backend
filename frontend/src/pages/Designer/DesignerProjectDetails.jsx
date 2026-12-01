// frontend/src/pages/Designer/DesignerProjectDetails.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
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

import * as designerService from '../../services/designerService';

import {
    getMyProject,
    getProjectCheckpoints,
    updateCheckpoint,
    updateRender,
    getPresentation,
    updatePresentation
} from '../../services/designerService';

/* =========================================================
   File Upload (from device — any file type)

   - إذا أضفت دالة uploadFile(file, folder) في designerService
     (ترفع الملف على التخزين وترجع { url, name } أو الرابط فقط)
     فالصفحة هتستخدمها تلقائيًا.
   - غير كده بتحوّل الملف لـ data URL (حد أقصى MAX_INLINE_MB).
========================================================= */

const MAX_INLINE_MB = 8;

function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('تعذر قراءة الملف.'));

        reader.readAsDataURL(file);
    });
}

async function uploadFileFromDevice(file, folder) {
    if (typeof designerService.uploadFile === 'function') {
        const result = await designerService.uploadFile(file, folder);

        const url =
            typeof result === 'string'
                ? result
                : result?.url || result?.fileUrl || result?.link || '';

        if (!url) {
            throw new Error('فشل رفع الملف: لم يتم استلام رابط الملف.');
        }

        return {
            url,
            name: (typeof result === 'object' && result?.name) || file.name
        };
    }

    if (file.size > MAX_INLINE_MB * 1024 * 1024) {
        throw new Error(`حجم الملف أكبر من ${MAX_INLINE_MB}MB.`);
    }

    return {
        url: await readFileAsDataUrl(file),
        name: file.name
    };
}

/** روابط data: لا تُفتح مباشرة في تبويب جديد، فنحوّلها لـ Blob. */
function openFileUrl(event, url) {
    if (!String(url || '').startsWith('data:')) return;

    event.preventDefault();

    try {
        const [meta, payload] = String(url).split(',');
        const mime =
            (meta.match(/data:(.*?)(;base64)?$/) || [])[1] ||
            'application/octet-stream';

        const binary = atob(payload);
        const bytes = new Uint8Array(binary.length);

        for (let index = 0; index < binary.length; index += 1) {
            bytes[index] = binary.charCodeAt(index);
        }

        const blobUrl = URL.createObjectURL(
            new Blob([bytes], { type: mime })
        );

        window.open(blobUrl, '_blank', 'noopener');
    } catch {
        // ignore
    }
}

/* =========================================================
   Helpers
========================================================= */

function getId(item) {
    if (!item) return '';

    return item._id || item.id || item.mongoId || '';
}

function getProjectName(project) {
    return (
        project?.projectName ||
        project?.name ||
        project?.title ||
        'مشروع بدون اسم'
    );
}

function formatDate(value) {
    if (!value) return 'غير محدد';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return String(value);

    return date.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'long',
        day: 'numeric'
    });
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

    return '↻ قيد التنفيذ';
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

function isImageFile(url, name) {
    if (String(url || '').startsWith('data:image/')) return true;

    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

/**
 * يفصل رابط ملف الـ Brief عن نصه.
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
        checkpoint?.id ||
        checkpoint?._id ||
        checkpoint?.checkpointId ||
        ''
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
        checkpoint?.status === 'approved' ||
        checkpoint?.isCompleted === true ||
        checkpoint?.completed === true ||
        checkpoint?.completion === true
    );
}

/** approved | revision | review | waiting */
function getCheckpointState(checkpoint) {
    if (isCheckpointApproved(checkpoint)) return 'approved';

    if (checkpoint?.status === 'revision_requested') return 'revision';

    if (getCheckpointFile(checkpoint).url) return 'review';

    return 'waiting';
}

const CHECKPOINT_STATE_LABELS = {
    approved: 'معتمدة ✓',
    revision: 'تعديل مطلوب',
    review: 'بانتظار مراجعة المنسق',
    waiting: 'بانتظار رفع ملفك'
};

function getAssignmentType(project, user) {
    if (!project || !user) return 'assigned';

    const userId = getId(user) || user?.firebaseUid;

    const mainDesigner = project?.assignedDesigner;
    const presenter = project?.assignedPresenter;

    const mainDesignerId =
        project?.assignedDesignerId ||
        getId(mainDesigner) ||
        mainDesigner?.firebaseUid;

    const presenterId =
        project?.assignedPresenterId ||
        getId(presenter) ||
        presenter?.firebaseUid;

    const isMain = Boolean(
        userId && mainDesignerId && String(userId) === String(mainDesignerId)
    );

    const isPresenter = Boolean(
        userId && presenterId && String(userId) === String(presenterId)
    );

    if (isMain && isPresenter) return 'both';
    if (isMain) return 'main';
    if (isPresenter) return 'presentation';

    return 'assigned';
}

/* =========================================================
   Component
========================================================= */

export default function DesignerProjectDetails() {
    const navigate = useNavigate();

    const { projectId } = useParams();

    const [user, setUser] = useState(null);
    const [project, setProject] = useState(null);
    const [checkpoints, setCheckpoints] = useState([]);
    const [presentation, setPresentation] = useState(null);

    const [loading, setLoading] = useState(true);

    /* '' | 'cp-<id>' | 'render' | 'presentation' | 'note' */
    const [busy, setBusy] = useState('');

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const [presenterNote, setPresenterNote] = useState('');

    /* =====================================================
       Verify User
    ===================================================== */

    const verifyUser = useCallback(async () => {
        const currentUser = await getCurrentUser();

        if (!currentUser || currentUser.role !== 'designer') {
            navigate('/login', { replace: true });
            return null;
        }

        setUser(currentUser);

        return currentUser;
    }, [navigate]);

    /* =====================================================
       Load Project
    ===================================================== */

    const loadProject = useCallback(async () => {
        try {
            setLoading(true);
            setError('');
            setSuccess('');

            const currentUser = await verifyUser();

            if (!currentUser) return;

            if (!projectId) {
                setError('معرف المشروع غير موجود.');
                return;
            }

            const [projectData, checkpointsResponse] = await Promise.all([
                getMyProject(projectId),
                getProjectCheckpoints(projectId)
            ]);

            if (!projectData) {
                setError('لم يتم العثور على المشروع.');
                return;
            }

            setProject(projectData);

            setCheckpoints(
                Array.isArray(checkpointsResponse) ? checkpointsResponse : []
            );

            setPresenterNote(projectData?.presenterNote || '');

            /*
             * Presentation is optional.
             * If the endpoint is not available or the Designer is not
             * the presenter, the main project data remains usable.
             */
            try {
                const presentationResponse = await getPresentation(projectId);

                setPresentation(presentationResponse);

                if (presentationResponse) {
                    setPresenterNote(
                        (previous) =>
                            presentationResponse?.presenterNote ?? previous
                    );

                    setProject((previous) =>
                        previous
                            ? {
                                ...previous,
                                presentationFileLink:
                                    presentationResponse?.presentationFileLink ??
                                    previous.presentationFileLink,
                                presentationFileName:
                                    presentationResponse?.presentationFileName ??
                                    previous.presentationFileName
                            }
                            : previous
                    );
                }
            } catch (presentationError) {
                console.warn(
                    'Presentation data could not be loaded:',
                    presentationError
                );

                setPresentation(null);
            }
        } catch (err) {
            console.error('Designer Project Details Error:', err);

            if (err?.status === 401 || err?.status === 403) {
                navigate('/login', { replace: true });
                return;
            }

            setError(err?.message || 'حدث خطأ أثناء تحميل المشروع.');
        } finally {
            setLoading(false);
        }
    }, [navigate, projectId, verifyUser]);

    useEffect(() => {
        loadProject();
    }, [loadProject]);

    /* =====================================================
       Assignment Type
    ===================================================== */

    const assignmentType = useMemo(
        () => getAssignmentType(project, user),
        [project, user]
    );

    const canEditProject =
        assignmentType === 'main' || assignmentType === 'both';

    const canEditPresentation =
        assignmentType === 'presentation' || assignmentType === 'both';

    /* =====================================================
       Checkpoint upload
    ===================================================== */

    const handleCheckpointUpload = async (checkpoint, event) => {
        const file = event.target.files?.[0];

        event.target.value = '';

        if (!file) return;

        const checkpointId = getCheckpointId(checkpoint);

        if (!checkpointId) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        try {
            setBusy(`cp-${checkpointId}`);
            setError('');
            setSuccess('');

            const uploaded = await uploadFileFromDevice(file, 'checkpoints');

            const response = await updateCheckpoint(
                projectId,
                checkpointId,
                {
                    fileUrl: uploaded.url,
                    fileName: uploaded.name
                }
            );

            const wasRevision = checkpoint?.status === 'revision_requested';

            setCheckpoints((previous) =>
                previous.map((item) => {
                    if (String(getCheckpointId(item)) !== String(checkpointId)) {
                        return item;
                    }

                    const base = {
                        ...item,
                        fileUrl: uploaded.url,
                        fileName: uploaded.name,
                        status: wasRevision ? 'submitted' : item.status
                    };

                    return response?.checkpoint
                        ? { ...base, ...response.checkpoint }
                        : base;
                })
            );

            setSuccess('تم رفع الملف وإرساله للمنسق للمراجعة.');
        } catch (err) {
            console.error('Checkpoint upload error:', err);

            setError(err?.message || 'تعذر رفع ملف الـ Checkpoint.');
        } finally {
            setBusy('');
        }
    };

    /* =====================================================
       Render upload
    ===================================================== */

    const handleRenderUpload = async (event) => {
        const file = event.target.files?.[0];

        event.target.value = '';

        if (!file) return;

        if (!canEditProject) {
            setError('ليس لديك صلاحية تعديل بيانات الـ Render لهذا المشروع.');
            return;
        }

        try {
            setBusy('render');
            setError('');
            setSuccess('');

            const uploaded = await uploadFileFromDevice(file, 'render');

            const payload = {
                renderFileLink: uploaded.url,
                renderFileName: uploaded.name,
                renderStatus: project?.renderStatus || ''
            };

            const response = await updateRender(projectId, payload);

            const updatedProject = response?.project || {};

            setProject((previous) =>
                previous
                    ? { ...previous, ...updatedProject, ...payload }
                    : previous
            );

            setSuccess('تم رفع ملف الـ Render بنجاح.');
        } catch (err) {
            console.error('Render upload error:', err);

            setError(err?.message || 'تعذر رفع ملف الـ Render.');
        } finally {
            setBusy('');
        }
    };

    /* =====================================================
       Presentation upload / note
    ===================================================== */

    const savePresentation = async (overrides = {}, key = 'presentation') => {
        if (!canEditPresentation) {
            setError('ليس لديك صلاحية تعديل العرض التقديمي لهذا المشروع.');
            return false;
        }

        const payload = {
            presentationFileLink:
                overrides.presentationFileLink ??
                project?.presentationFileLink ??
                '',
            presentationFileName:
                overrides.presentationFileName ??
                project?.presentationFileName ??
                '',
            presenterNote: overrides.presenterNote ?? presenterNote
        };

        try {
            setBusy(key);
            setError('');
            setSuccess('');

            const response = await updatePresentation(projectId, payload);

            const updatedProject = response?.project || {};

            setPresentation(response);

            setProject((previous) =>
                previous
                    ? { ...previous, ...updatedProject, ...payload }
                    : previous
            );

            return true;
        } catch (err) {
            console.error('Presentation update error:', err);

            setError(err?.message || 'تعذر حفظ بيانات العرض التقديمي.');

            return false;
        } finally {
            setBusy('');
        }
    };

    const handlePresentationUpload = async (event) => {
        const file = event.target.files?.[0];

        event.target.value = '';

        if (!file) return;

        try {
            setBusy('presentation');
            setError('');

            const uploaded = await uploadFileFromDevice(file, 'presentation');

            const saved = await savePresentation(
                {
                    presentationFileLink: uploaded.url,
                    presentationFileName: uploaded.name
                },
                'presentation'
            );

            if (saved) {
                setSuccess('تم رفع ملف العرض التقديمي بنجاح.');
            }
        } catch (err) {
            console.error('Presentation upload error:', err);

            setError(err?.message || 'تعذر رفع ملف العرض التقديمي.');
            setBusy('');
        }
    };

    const handleSaveNote = async () => {
        const saved = await savePresentation({ presenterNote }, 'note');

        if (saved) {
            setSuccess('تم حفظ ملاحظات العرض.');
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
        navigate('/designer/dashboard');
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

                    <p>
                        لم يتم العثور على المشروع أو ليس لديك صلاحية الوصول إليه.
                    </p>

                    <button type="button" onClick={handleBack}>
                        العودة للمشاريع
                    </button>

                </main>

                <style>{pageStyles}</style>
            </div>
        );
    }

    /* =====================================================
       Derived Data
    ===================================================== */

    const currentStatus = normalizeStatus(project.status);

    const briefInfo = getBriefInfo(project);

    const approvedCount = checkpoints.filter(isCheckpointApproved).length;

    const progress = checkpoints.length
        ? Math.round((approvedCount / checkpoints.length) * 100)
        : 0;

    const designerName =
        project?.assignedDesignerName ||
        project?.assignedDesigner?.name ||
        project?.assignedDesigner?.displayName ||
        'غير محدد';

    const presenterName =
        project?.assignedPresenterName ||
        project?.assignedPresenter?.name ||
        project?.assignedPresenter?.displayName ||
        'غير محدد';

    const roleLabel =
        assignmentType === 'main'
            ? 'مصمم المشروع'
            : assignmentType === 'presentation'
                ? 'مصمم العرض'
                : assignmentType === 'both'
                    ? 'مصمم المشروع والعرض'
                    : 'مصمم';

    const renderUploading = busy === 'render';
    const presentationUploading = busy === 'presentation';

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

                            <h1>{getProjectName(project)}</h1>

                            <span className="project-id">
                                ID: {getId(project) || '—'}
                            </span>

                        </div>

                    </div>

                    <div className="role-card">
                        <span>مهمتك في المشروع</span>
                        <strong>{roleLabel}</strong>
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

                        </div>

                        <div className="details-content">

                            {/* Project name */}
                            <div className="info-item full">
                                <span>اسم المشروع</span>
                                <strong>{getProjectName(project)}</strong>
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

                    </section>

                    {/* Side Panel */}

                    <aside className="side-column">

                        {/* Status */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>حالة المشروع</h2>
                            </div>

                            <div className="status-display">
                                <span className={`big-status ${currentStatus === 'completed' ? 'completed' : currentStatus === 'pending' ? 'pending' : 'progress'}`}>
                                    {getStatusLabel(currentStatus)}
                                </span>
                            </div>

                            <p className="permission-note">
                                تغيير حالة المشروع وإنهاؤه من صلاحيات الـ Coordinator.
                            </p>

                        </section>

                        {/* Team */}

                        <section className="side-card">

                            <div className="side-card-header">
                                <h2>فريق المشروع</h2>
                            </div>

                            <div className="person-row">
                                <div className="person-icon designer">🎨</div>
                                <div className="person-info">
                                    <span>مصمم المشروع</span>
                                    <strong>{designerName}</strong>
                                </div>
                            </div>

                            <div className="person-row">
                                <div className="person-icon presenter">🖥️</div>
                                <div className="person-info">
                                    <span>مصمم العرض</span>
                                    <strong>{presenterName}</strong>
                                </div>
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
                                ارفع تصميم كل مرحلة، وانتظر اعتماد المنسق أو تعليقه.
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

                    {checkpoints.length === 0 ? (

                        <div className="cp-empty">
                            <span>لا توجد Checkpoints مضافة لهذا المشروع حتى الآن.</span>
                        </div>

                    ) : (

                        <div className="cp-list">

                            {checkpoints.map((checkpoint, index) => {

                                const id = getCheckpointId(checkpoint);
                                const file = getCheckpointFile(checkpoint);
                                const state = getCheckpointState(checkpoint);
                                const approved = state === 'approved';
                                const uploading = busy === `cp-${id}`;
                                const canUpload = canEditProject && !approved;

                                return (
                                    <div
                                        className="cp-row"
                                        key={id || `cp-${index}`}
                                    >

                                        {/* 1) Left: the checkpoint title */}

                                        <div className={`cp-box cp-title-box state-${state}`}>

                                            <span className="cp-index">{index + 1}</span>

                                            <strong dir="auto">
                                                {checkpoint.title || checkpoint.name || `Checkpoint ${index + 1}`}
                                            </strong>

                                            {(checkpoint.description || checkpoint.note) && (
                                                <small dir="auto">
                                                    {checkpoint.description || checkpoint.note}
                                                </small>
                                            )}

                                            <span className={`cp-state ${state}`}>
                                                {CHECKPOINT_STATE_LABELS[state]}
                                            </span>

                                        </div>

                                        {/* 2) Middle: upload from device + preview */}

                                        <div className={`cp-box cp-design-box ${approved ? 'approved' : ''}`}>

                                            {approved && (
                                                <span className="cp-approved-mark" title="تم الاعتماد">✓</span>
                                            )}

                                            {file.url && (
                                                isImageFile(file.url, file.name) ? (
                                                    <a
                                                        href={file.url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="cp-image-link"
                                                        onClick={(event) => openFileUrl(event, file.url)}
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
                                                        onClick={(event) => openFileUrl(event, file.url)}
                                                    >
                                                        <span>📎</span>
                                                        <strong dir="auto">{file.name || 'ملف التصميم'}</strong>
                                                        <small>فتح الملف ↗</small>
                                                    </a>
                                                )
                                            )}

                                            {!file.url && !canEditProject && (
                                                <div className="cp-design-empty">
                                                    <span>🖼️</span>
                                                    <small>لم يتم رفع تصميم بعد</small>
                                                </div>
                                            )}

                                            {canUpload && (
                                                <label className={`upload-button ${uploading ? 'is-busy' : ''}`}>
                                                    <input
                                                        type="file"
                                                        onChange={(event) => handleCheckpointUpload(checkpoint, event)}
                                                        disabled={Boolean(busy)}
                                                    />
                                                    {uploading
                                                        ? 'جاري الرفع...'
                                                        : file.url
                                                            ? '⬆ تغيير الملف'
                                                            : '⬆ رفع ملف من الجهاز'}
                                                </label>
                                            )}

                                        </div>

                                        {/* 3) Right: waiting / Done / coordinator comment */}

                                        <div className={`cp-box cp-result-box result-${state}`}>

                                            {approved && (
                                                <div className="cp-result-done">
                                                    <b>✓</b>
                                                    <strong>Done</strong>
                                                    <small>تم اعتماد التصميم</small>
                                                </div>
                                            )}

                                            {state === 'revision' && (
                                                <div className="cp-result-edit">

                                                    <span className="cp-result-title">
                                                        تعديل مطلوب
                                                    </span>

                                                    <div className="cp-comment">
                                                        <span>تعليق المنسق</span>
                                                        <p dir="auto">
                                                            {checkpoint.revisionNote || 'لا يوجد تعليق مكتوب.'}
                                                        </p>
                                                    </div>

                                                </div>
                                            )}

                                            {(state === 'review' || state === 'waiting') && (
                                                <div className="cp-result-wait">
                                                    <b>⏳</b>
                                                    <strong>
                                                        {state === 'review'
                                                            ? 'بانتظار مراجعة المنسق'
                                                            : 'بانتظار رفع الملف'}
                                                    </strong>
                                                    <small>
                                                        {state === 'review'
                                                            ? 'سيظهر هنا Done أو تعليق التعديل.'
                                                            : 'ارفع تصميمك ليراجعه المنسق.'}
                                                    </small>
                                                </div>
                                            )}

                                        </div>

                                    </div>
                                );
                            })}

                        </div>
                    )}

                </section>

                {/* =================================================
                    Files: Render + Presentation
                ================================================= */}

                <section className="files-card">

                    <div className="section-title-block">
                        <h2>ملفات المشروع</h2>
                        <p>ارفع ملفات الـ Render والعرض التقديمي من جهازك (أي نوع ملف).</p>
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
                                                onClick={(event) => openFileUrl(event, project.renderFileLink)}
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
                                            onClick={(event) => openFileUrl(event, project.renderFileLink)}
                                        >
                                            <span dir="auto">
                                                {project.renderFileName || 'فتح ملف الـ Render'}
                                            </span>
                                            <b>↗</b>
                                        </a>
                                    </>
                                ) : (
                                    <div className="file-empty">
                                        لم يتم رفع ملف Render بعد.
                                    </div>
                                )}

                                {canEditProject ? (
                                    <label className={`upload-button wide ${renderUploading ? 'is-busy' : ''}`}>
                                        <input
                                            type="file"
                                            onChange={handleRenderUpload}
                                            disabled={Boolean(busy)}
                                        />
                                        {renderUploading
                                            ? 'جاري الرفع...'
                                            : project.renderFileLink
                                                ? '⬆ تغيير ملف الـ Render'
                                                : '⬆ رفع ملف Render من الجهاز'}
                                    </label>
                                ) : (
                                    <small className="permission-note">
                                        رفع الـ Render من صلاحيات مصمم المشروع.
                                    </small>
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
                                {presentation && (
                                    <em className={`file-status ${project.isPresentationApproved ? 'ok' : ''}`}>
                                        {project.isPresentationApproved ? '✓ معتمد' : 'غير معتمد'}
                                    </em>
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
                                                onClick={(event) => openFileUrl(event, project.presentationFileLink)}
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
                                            onClick={(event) => openFileUrl(event, project.presentationFileLink)}
                                        >
                                            <span dir="auto">
                                                {project.presentationFileName || 'فتح العرض التقديمي'}
                                            </span>
                                            <b>↗</b>
                                        </a>
                                    </>
                                ) : (
                                    <div className="file-empty">
                                        لم يتم رفع ملف العرض التقديمي بعد.
                                    </div>
                                )}

                                {canEditPresentation ? (
                                    <>
                                        <label className={`upload-button wide ${presentationUploading ? 'is-busy' : ''}`}>
                                            <input
                                                type="file"
                                                onChange={handlePresentationUpload}
                                                disabled={Boolean(busy)}
                                            />
                                            {presentationUploading
                                                ? 'جاري الرفع...'
                                                : project.presentationFileLink
                                                    ? '⬆ تغيير ملف العرض'
                                                    : '⬆ رفع ملف العرض من الجهاز'}
                                        </label>

                                        <div className="note-box">

                                            <label>ملاحظات مقدم العرض</label>

                                            <textarea
                                                value={presenterNote}
                                                onChange={(event) => setPresenterNote(event.target.value)}
                                                rows={4}
                                                dir="auto"
                                                placeholder="اكتب ملاحظات العرض..."
                                                disabled={Boolean(busy)}
                                            />

                                            <button
                                                type="button"
                                                onClick={handleSaveNote}
                                                disabled={Boolean(busy)}
                                            >
                                                {busy === 'note' ? 'جاري الحفظ...' : 'حفظ الملاحظات'}
                                            </button>

                                        </div>
                                    </>
                                ) : (
                                    <>
                                        {project.presenterNote && (
                                            <div className="file-note">
                                                <span>Presenter Note</span>
                                                <p dir="auto">{project.presenterNote}</p>
                                            </div>
                                        )}

                                        <small className="permission-note">
                                            رفع العرض التقديمي من صلاحيات مصمم العرض.
                                        </small>
                                    </>
                                )}

                            </div>

                        </div>

                    </div>

                </section>

            </main>

            <style>{pageStyles}</style>

        </div>
    );
}

/* =========================================================
   Styles
========================================================= */

const pageStyles = `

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

    .empty-project { min-height: 100vh; padding-top: 150px; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #f8fafc; direction: rtl; text-align: center; }
    .empty-icon { width: 70px; height: 70px; border-radius: 18px; background: #ffffff; display: flex; align-items: center; justify-content: center; font-size: 30px; margin-bottom: 15px; }
    .empty-project h1 { margin: 0 0 8px; font-size: 24px; }
    .empty-project p { margin: 0 0 20px; color: #64748b; max-width: 460px; line-height: 1.8; }
    .empty-project button { border: none; background: #111827; color: #ffffff; border-radius: 10px; padding: 12px 18px; cursor: pointer; font-family: inherit; font-weight: 800; }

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

    .role-card {
        min-width: 190px;
        padding: 12px 16px;
        border: 1px solid #e2e8f0;
        border-radius: 13px;
        background: #ffffff;
    }

    .role-card span {
        display: block;
        margin-bottom: 5px;
        color: #94a3b8;
        font-size: 10px;
        font-weight: 700;
    }

    .role-card strong { color: #334155; font-size: 13px; }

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

    .permission-note {
        display: block;
        margin: 0;
        color: #94a3b8;
        font-size: 11px;
        line-height: 1.8;
        text-align: center;
    }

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

    /* =============================================
       Upload button (hidden file input, any type)
    ============================================= */

    .upload-button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 40px;
        padding: 0 16px;
        border: 1px solid #111827;
        border-radius: 10px;
        background: #111827;
        color: #ffffff;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
        cursor: pointer;
        text-align: center;
        transition: background 0.2s ease, transform 0.2s ease;
    }

    .upload-button input { display: none; }

    .upload-button:hover { background: #000000; transform: translateY(-1px); }

    .upload-button.wide { width: 100%; min-height: 44px; }

    .upload-button.is-busy { opacity: 0.6; cursor: progress; pointer-events: none; }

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

    .cp-empty {
        min-height: 130px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 22px;
        border: 2px dashed #cbd5e1;
        border-radius: 15px;
        background: #f8fafc;
        color: #94a3b8;
        font-size: 12px;
        text-align: center;
    }

    /* Rows: [title | upload | result] — left to right */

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
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 12px;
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
        max-height: 220px;
        object-fit: contain;
        border-radius: 9px;
    }

    .cp-file-link {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        max-width: 100%;
        padding: 8px;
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

    /* Result box (right): waiting / Done / comment */

    .cp-result-box {
        display: flex;
        align-items: center;
        justify-content: center;
    }

    .cp-result-box.result-approved { border: 2px solid #16a34a; background: #dcfce7; }
    .cp-result-box.result-revision { border-color: #fde68a; background: #fffbeb; align-items: stretch; justify-content: flex-start; }

    .cp-result-done,
    .cp-result-wait {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 6px;
        text-align: center;
    }

    .cp-result-done b {
        width: 44px;
        height: 44px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #16a34a;
        color: #ffffff;
        font-size: 24px;
    }

    .cp-result-done strong { color: #166534; font-size: 20px; font-weight: 900; direction: ltr; }
    .cp-result-done small { color: #15803d; font-size: 11px; font-weight: 700; }

    .cp-result-wait b { font-size: 30px; }
    .cp-result-wait strong { color: #475569; font-size: 13px; font-weight: 900; }
    .cp-result-wait small { color: #94a3b8; font-size: 11px; line-height: 1.6; }

    .cp-result-edit {
        width: 100%;
        display: flex;
        flex-direction: column;
        gap: 10px;
    }

    .cp-result-title {
        align-self: flex-start;
        padding: 5px 10px;
        border-radius: 999px;
        background: #fef3c7;
        color: #92400e;
        font-size: 10px;
        font-weight: 900;
    }

    .cp-comment {
        padding: 10px 11px;
        border: 1px solid #fde68a;
        border-radius: 10px;
        background: #ffffff;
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
        background: #334155;
        color: #ffffff;
        text-decoration: none;
        font-size: 12px;
        font-weight: 800;
    }

    .file-open span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .file-open:hover { background: #1e293b; }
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

    .note-box { display: flex; flex-direction: column; gap: 7px; }

    .note-box label { color: #475569; font-size: 11px; font-weight: 800; }

    .note-box textarea {
        width: 100%;
        padding: 10px 12px;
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

    .note-box textarea:focus { border-color: #64748b; }

    .note-box button {
        align-self: flex-start;
        min-height: 38px;
        padding: 0 16px;
        border: 1px solid #cbd5e1;
        border-radius: 9px;
        background: #ffffff;
        color: #334155;
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
    }

    .note-box button:hover { background: #f1f5f9; }
    .note-box button:disabled { opacity: 0.55; cursor: not-allowed; }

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
        .role-card { width: 100%; min-width: 0; }
        .title-row h1 { font-size: 24px; }

        .details-content,
        .files-grid,
        .side-column { grid-template-columns: 1fr; }
    }

    @media (max-width: 450px) {
        .main-card,
        .files-card,
        .cp-card,
        .side-card { padding: 17px; }
    }

`;