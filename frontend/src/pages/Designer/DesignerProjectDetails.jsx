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

import {
    getMyProject,
    getProjectCheckpoints,
    updateCheckpoint,
    updateRender,
    getPresentation,
    updatePresentation,
    uploadDesignerFile,
    MAX_UPLOAD_LABEL,
} from '../../services/designerService';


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

function formatBytes(bytes) {
    const size = Number(bytes) || 0;

    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;

    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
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

    return 'قيد التنفيذ';
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

function isImageFile(url, name) {
    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

/** يفصل رابط ملف الـ Brief عن نصه واسمه */
function getBriefInfo(project) {
    const brief = String(project?.brief || '').trim();

    const url =
        project?.briefFileUrl ||
        (isUrl(brief) ? brief : '');

    const name =
        project?.briefFileName ||
        (isUrl(project?.briefName) ? '' : project?.briefName) ||
        'فتح ملف الـ Brief';

    let text = isUrl(brief)
        ? ''
        : (brief || (isUrl(project?.briefName) ? '' : project?.briefName) || '');

    // لو النص هو نفسه اسم الملف، منكررهوش
    if (url && text === name) {
        text = '';
    }

    return { url, text, name };
}

function getPersonName(value, fallbackName) {
    if (value && typeof value === 'object') {
        return value.name || value.displayName || value.email || fallbackName || 'غير معين';
    }

    return fallbackName || 'غير معين';
}

function getCheckpointId(checkpoint) {
    return (
        checkpoint?._id ||
        checkpoint?.id ||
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
    review: 'بانتظار المراجعة',
    waiting: 'بانتظار رفع التصميم'
};

/** كل المعرفات الممكنة للمستخدم أو الشخص (Mongo id / Firebase uid ...) */
function collectIds(value) {
    const ids = new Set();

    const add = (item) => {
        if (item !== undefined && item !== null && item !== '') {
            ids.add(String(item));
        }
    };

    if (!value) return ids;

    if (typeof value !== 'object') {
        add(value);
        return ids;
    }

    add(value._id);
    add(value.id);
    add(value.mongoId);
    add(value.uid);
    add(value.firebaseUid);

    return ids;
}

function getEmail(value) {
    if (!value || typeof value !== 'object') return '';

    return String(value.email || '').trim().toLowerCase();
}

/**
 * هل المستخدم هو نفس الشخص؟
 * بنقارن بكل المعرفات الممكنة، وبالإيميل كاحتياطي،
 * لأن الـ id اللي في بيانات تسجيل الدخول ممكن يكون Firebase uid
 * بينما المشروع بيرجّع Mongo _id.
 */
function isSamePerson(user, person, fallbackId = '') {
    if (!user || (!person && !fallbackId)) return false;

    const userIds = collectIds(user);
    const personIds = collectIds(person);

    if (fallbackId) {
        personIds.add(String(fallbackId));
    }

    for (const id of userIds) {
        if (personIds.has(id)) return true;
    }

    const userEmail = getEmail(user);
    const personEmail = getEmail(person);

    return Boolean(userEmail && personEmail && userEmail === personEmail);
}

/** main | presentation | both | assigned */
function getAssignmentType(project, user) {
    if (!project || !user) {
        return 'assigned';
    }

    const isMain = isSamePerson(
        user,
        project?.assignedDesigner,
        project?.assignedDesignerId
    );

    const isPresenter = isSamePerson(
        user,
        project?.assignedPresenter,
        project?.assignedPresenterId
    );

    if (isMain && isPresenter) return 'both';
    if (isMain) return 'main';
    if (isPresenter) return 'presentation';

    return 'assigned';
}

function getAssignmentLabel(type) {
    if (type === 'main') return 'مصمم المشروع';
    if (type === 'presentation') return 'مصمم العرض';
    if (type === 'both') return 'مصمم المشروع والعرض';

    return 'مصمم';
}


/* =========================================================
   File Picker (accepts ANY file type)
========================================================= */

function FilePicker({
    id,
    file,
    onChange,
    busy,
    progress
}) {
    return (
        <div className="file-picker">

            <input
                id={id}
                type="file"
                onChange={(event) =>
                    onChange(event.target.files?.[0] || null)
                }
                disabled={busy}
            />

            <small className="file-limit-hint">
                الحد الأقصى {MAX_UPLOAD_LABEL}، وللملفات الأكبر استخدم خانة "أو رابط ملف".
            </small>

            {file && (
                <small className="selected-file">
                    الملف المختار: {file.name} — {formatBytes(file.size)}
                </small>
            )}

            {busy && file && (
                <div className="upload-progress">

                    <div>
                        <span>جاري رفع الملف</span>
                        <strong>{progress}%</strong>
                    </div>

                    <progress value={progress} max="100" />

                </div>
            )}

        </div>
    );
}


/* =========================================================
   Current file preview
========================================================= */

function FileBlock({ url, name, emptyText, openText }) {
    if (!url) {
        return <div className="file-empty">{emptyText}</div>;
    }

    return (
        <>
            {isImageFile(url, name) && (
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="file-preview"
                >
                    <img src={url} alt={name || 'الملف'} />
                </a>
            )}

            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="file-open"
            >
                <span dir="auto">{name || openText}</span>
                <b>↗</b>
            </a>
        </>
    );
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
    const [saving, setSaving] = useState(false);
    const [checkpointSaving, setCheckpointSaving] = useState('');

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    /* Uploads */

    const [uploadProgress, setUploadProgress] = useState(0);

    const [renderFile, setRenderFile] = useState(null);
    const [presentationFile, setPresentationFile] = useState(null);
    const [checkpointFile, setCheckpointFile] = useState(null);

    const [renderForm, setRenderForm] = useState({
        renderFileLink: '',
        renderFileName: '',
        renderStatus: ''
    });

    const [presentationForm, setPresentationForm] = useState({
        presentationFileLink: '',
        presentationFileName: '',
        presenterNote: ''
    });

    const [checkpointModal, setCheckpointModal] = useState(null);

    const [checkpointForm, setCheckpointForm] = useState({
        fileUrl: '',
        fileName: ''
    });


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

            const projectData = await getMyProject(projectId);

            if (!projectData) {
                setError('لم يتم العثور على المشروع.');
                return;
            }

            setProject(projectData);

            setRenderForm({
                renderFileLink: projectData?.renderFileLink || '',
                renderFileName: projectData?.renderFileName || '',
                renderStatus: projectData?.renderStatus || ''
            });

            setPresentationForm({
                presentationFileLink: projectData?.presentationFileLink || '',
                presentationFileName: projectData?.presentationFileName || '',
                presenterNote: projectData?.presenterNote || ''
            });

            const type = getAssignmentType(projectData, currentUser);

            if (type === 'assigned') {
                console.warn(
                    'Designer is not matched as main designer or presenter. IDs:',
                    {
                        user: Array.from(collectIds(currentUser)),
                        userEmail: getEmail(currentUser),
                        assignedDesigner: Array.from(
                            collectIds(projectData?.assignedDesigner)
                        ),
                        assignedDesignerId: projectData?.assignedDesignerId,
                        assignedPresenter: Array.from(
                            collectIds(projectData?.assignedPresenter)
                        ),
                        assignedPresenterId: projectData?.assignedPresenterId
                    }
                );
            }

            /*
             * Checkpoints + Render belong to the main project designer only.
             */
            if (type === 'main' || type === 'both') {
                let list = [];

                try {
                    const response = await getProjectCheckpoints(projectId);

                    list = Array.isArray(response) ? response : [];
                } catch (checkpointError) {
                    console.warn('Checkpoints could not be loaded:', checkpointError);

                    list = Array.isArray(projectData?.checkpoints)
                        ? projectData.checkpoints
                        : [];
                }

                setCheckpoints(list);
            } else {
                setCheckpoints([]);
            }

            /*
             * Presentation belongs to the presentation designer only.
             * The request is skipped for everyone else (no 403 in console).
             */
            if (type === 'presentation' || type === 'both') {
                try {
                    const presentationResponse = await getPresentation(projectId);

                    setPresentation(presentationResponse);

                    if (presentationResponse) {
                        setPresentationForm((previous) => ({
                            presentationFileLink:
                                presentationResponse?.presentationFileLink ??
                                previous.presentationFileLink,

                            presentationFileName:
                                presentationResponse?.presentationFileName ??
                                previous.presentationFileName,

                            presenterNote:
                                presentationResponse?.presenterNote ??
                                previous.presenterNote
                        }));
                    }
                } catch (presentationError) {
                    console.warn(
                        'Presentation data could not be loaded:',
                        presentationError
                    );

                    setPresentation(null);
                }
            } else {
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

    // Checkpoints + Render
    const canEditProject =
        assignmentType === 'main' ||
        assignmentType === 'both';

    // Presentation
    const canEditPresentation =
        assignmentType === 'presentation' ||
        assignmentType === 'both';

    // The Coordinator / Manager pressed "Start Render"
    const renderUnlocked = Boolean(project?.isDoneAll);


    /* =====================================================
       Reload checkpoints from the server (best effort)
    ===================================================== */

    const refreshCheckpoints = async () => {
        try {
            const list = await getProjectCheckpoints(projectId);

            if (Array.isArray(list)) {
                setCheckpoints(list);
            }
        } catch (refreshError) {
            console.warn('Checkpoint refresh failed:', refreshError);
        }
    };


    /* =====================================================
       Checkpoint Modal
    ===================================================== */

    const openCheckpointEditor = (checkpoint) => {
        setCheckpointModal(checkpoint);

        setCheckpointForm({
            fileUrl: checkpoint?.fileUrl || checkpoint?.imageLink || '',
            fileName: checkpoint?.fileName || ''
        });

        setCheckpointFile(null);
        setUploadProgress(0);
        setError('');
        setSuccess('');
    };


    const closeCheckpointEditor = () => {
        if (checkpointSaving) return;

        setCheckpointModal(null);
        setCheckpointFile(null);
        setUploadProgress(0);

        setCheckpointForm({
            fileUrl: '',
            fileName: ''
        });
    };


    const saveCheckpoint = async (event) => {
        event.preventDefault();

        if (!checkpointModal) return;

        const checkpointId = getCheckpointId(checkpointModal);

        if (!checkpointId) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        if (!checkpointFile && !checkpointForm.fileUrl.trim()) {
            setError('اختر ملف التصميم أو ضع رابطًا قبل الحفظ.');
            return;
        }

        try {
            setCheckpointSaving(String(checkpointId));
            setError('');
            setSuccess('');
            setUploadProgress(0);

            let payload = {
                fileUrl: checkpointForm.fileUrl.trim(),
                fileName: checkpointForm.fileName.trim()
            };

            if (checkpointFile) {
                const uploaded = await uploadDesignerFile(
                    checkpointFile,
                    setUploadProgress
                );

                payload = {
                    fileUrl: uploaded.url,
                    fileName: uploaded.fileName
                };
            }

            const response = await updateCheckpoint(
                projectId,
                checkpointId,
                payload
            );

            const updatedCheckpoint = response?.checkpoint || response;

            setCheckpoints((previous) =>
                previous.map((checkpoint) =>
                    String(getCheckpointId(checkpoint)) ===
                    String(checkpointId)
                        ? {
                            ...checkpoint,
                            ...updatedCheckpoint,
                            ...payload
                        }
                        : checkpoint
                )
            );

            setSuccess('تم رفع التصميم وإرساله للمراجعة.');

            setCheckpointSaving('');
            setCheckpointModal(null);
            setCheckpointFile(null);
            setUploadProgress(0);

            await refreshCheckpoints();
        } catch (err) {
            console.error('Checkpoint update error:', err);

            setError(err?.message || 'تعذر تحديث الـ Checkpoint.');
        } finally {
            setCheckpointSaving('');
        }
    };


    /* =====================================================
       Quick upload (directly from the empty design box)
    ===================================================== */

    const quickUploadCheckpoint = async (checkpoint, file) => {
        if (!file) return;

        const checkpointId = getCheckpointId(checkpoint);

        if (!checkpointId) {
            setError('معرف الـ Checkpoint غير موجود.');
            return;
        }

        try {
            setCheckpointSaving(String(checkpointId));
            setError('');
            setSuccess('');
            setUploadProgress(0);

            const uploaded = await uploadDesignerFile(
                file,
                setUploadProgress
            );

            const payload = {
                fileUrl: uploaded.url,
                fileName: uploaded.fileName
            };

            const response = await updateCheckpoint(
                projectId,
                checkpointId,
                payload
            );

            const updatedCheckpoint = response?.checkpoint || response;

            setCheckpoints((previous) =>
                previous.map((item) =>
                    String(getCheckpointId(item)) === String(checkpointId)
                        ? {
                            ...item,
                            ...updatedCheckpoint,
                            ...payload
                        }
                        : item
                )
            );

            setSuccess('تم رفع التصميم وإرساله للمراجعة.');

            await refreshCheckpoints();
        } catch (err) {
            console.error('Quick checkpoint upload error:', err);

            setError(err?.message || 'تعذر رفع التصميم.');
        } finally {
            setCheckpointSaving('');
            setUploadProgress(0);
        }
    };


    /* =====================================================
       Render
    ===================================================== */

    const saveRender = async (event) => {
        event.preventDefault();

        if (!canEditProject) {
            setError('ليس لديك صلاحية رفع الـ Render لهذا المشروع.');
            return;
        }

        if (!renderUnlocked) {
            setError('لم تبدأ مرحلة الـ Render بعد.');
            return;
        }

        if (!renderFile && !renderForm.renderFileLink.trim()) {
            setError('اختر ملف الـ Render أو ضع رابطًا قبل الحفظ.');
            return;
        }

        try {
            setSaving(true);
            setError('');
            setSuccess('');
            setUploadProgress(0);

            let payload = { ...renderForm };

            if (renderFile) {
                const uploaded = await uploadDesignerFile(
                    renderFile,
                    setUploadProgress
                );

                payload = {
                    ...payload,
                    renderFileLink: uploaded.url,
                    renderFileName: uploaded.fileName
                };
            }

            const response = await updateRender(projectId, payload);

            const updatedProject = response?.project || response;

            setProject((previous) =>
                previous
                    ? {
                        ...previous,
                        ...updatedProject,
                        ...payload
                    }
                    : previous
            );

            setRenderForm(payload);
            setRenderFile(null);
            setUploadProgress(0);

            setSuccess('تم رفع ملف الـ Render بنجاح.');
        } catch (err) {
            console.error('Render update error:', err);

            setError(err?.message || 'تعذر حفظ بيانات الـ Render.');
        } finally {
            setSaving(false);
        }
    };


    /* =====================================================
       Presentation
    ===================================================== */

    const savePresentation = async (event) => {
        event.preventDefault();

        if (!canEditPresentation) {
            setError('ليس لديك صلاحية تعديل العرض التقديمي لهذا المشروع.');
            return;
        }

        try {
            setSaving(true);
            setError('');
            setSuccess('');
            setUploadProgress(0);

            let payload = { ...presentationForm };

            if (presentationFile) {
                const uploaded = await uploadDesignerFile(
                    presentationFile,
                    setUploadProgress
                );

                payload = {
                    ...payload,
                    presentationFileLink: uploaded.url,
                    presentationFileName: uploaded.fileName
                };
            }

            const response = await updatePresentation(projectId, payload);

            const updatedProject = response?.project || response;

            setPresentation(response);

            setProject((previous) =>
                previous
                    ? {
                        ...previous,
                        ...updatedProject,
                        ...payload
                    }
                    : previous
            );

            setPresentationForm(payload);
            setPresentationFile(null);
            setUploadProgress(0);

            setSuccess('تم رفع ملف العرض التقديمي بنجاح.');
        } catch (err) {
            console.error('Presentation update error:', err);

            setError(err?.message || 'تعذر حفظ بيانات العرض التقديمي.');
        } finally {
            setSaving(false);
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

    const designerName = getPersonName(
        project.assignedDesigner,
        project.assignedDesignerName
    );

    const presenterName = getPersonName(
        project.assignedPresenter,
        project.assignedPresenterName
    );

    const approvedCount = checkpoints.filter(isCheckpointApproved).length;

    const progress = checkpoints.length
        ? Math.round((approvedCount / checkpoints.length) * 100)
        : 0;

    const allApproved =
        checkpoints.length > 0 &&
        approvedCount === checkpoints.length;


    /* =====================================================
       Render Page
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

                    <div className="header-actions">
                        <span className="role-badge">
                            مهمتك: {getAssignmentLabel(assignmentType)}
                        </span>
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

                {/* Render started notice (main designer) */}

                {canEditProject && renderUnlocked && !project.renderFileLink && (
                    <div className="alert render-alert">
                        <span>🎬</span>
                        <span>بدأت مرحلة الـ Render. ارفع الملف النهائي من قسم Render بالأسفل.</span>
                    </div>
                )}

                {/* Main Grid */}

                <div className="details-grid">

                    {/* Project data (read only) */}

                    <section className="main-card">

                        <div className="card-header">
                            <div>
                                <h2>بيانات المشروع</h2>
                            </div>
                        </div>

                        <div className="details-content">

                            <div className="info-item full">
                                <span>اسم المشروع</span>
                                <strong>{getProjectName(project)}</strong>
                            </div>

                            <div className="info-item full brief-item">

                                <span>Brief</span>

                                {briefInfo.text && <p>{briefInfo.text}</p>}

                                {briefInfo.url ? (
                                    <a
                                        href={briefInfo.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="brief-link"
                                        dir="auto"
                                        title={briefInfo.url}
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

                            <p className="side-note">
                                تغيير حالة المشروع وإنهاؤه من صلاحيات المدير أو المنسق.
                            </p>

                        </section>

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
                    Checkpoints (main project designer only)
                ================================================= */}

                {canEditProject && (
                    <section className="cp-card">

                        <div className="cp-card-header">

                            <div>
                                <h2>Checkpoints</h2>
                                <p>
                                    ارفع تصميم كل مرحلة، وتابع اعتماد المدير أو المنسق أو التعديلات المطلوبة.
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
                                <span>📋</span>
                                <span>لم يضف المدير أو المنسق مراحل للمشروع حتى الآن.</span>
                            </div>

                        ) : (

                            <>
                                <div className="cp-list">

                                    {checkpoints.map((checkpoint, index) => {

                                        const id = getCheckpointId(checkpoint);
                                        const file = getCheckpointFile(checkpoint);
                                        const state = getCheckpointState(checkpoint);
                                        const approved = state === 'approved';
                                        const busy = String(checkpointSaving) === String(id);
                                        const canUpload = !approved && !renderUnlocked;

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
                                                            <small>لم ترفع تصميمًا لهذه المرحلة بعد</small>

                                                            {canUpload && (
                                                                <>
                                                                    <input
                                                                        id={`quick-upload-${id || index}`}
                                                                        type="file"
                                                                        className="cp-quick-input"
                                                                        disabled={Boolean(checkpointSaving)}
                                                                        onChange={(event) => {
                                                                            const picked = event.target.files?.[0];

                                                                            event.target.value = '';

                                                                            quickUploadCheckpoint(checkpoint, picked);
                                                                        }}
                                                                    />

                                                                    <label
                                                                        htmlFor={`quick-upload-${id || index}`}
                                                                        className={`cp-quick-upload ${
                                                                            checkpointSaving ? 'disabled' : ''
                                                                        }`}
                                                                    >
                                                                        {busy
                                                                            ? `جاري الرفع... ${uploadProgress}%`
                                                                            : '📁 رفع صورة من الجهاز'}
                                                                    </label>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}

                                                </div>

                                                {/* 3) Right: upload button + coordinator comment */}

                                                <div className="cp-box cp-actions-box">

                                                    <button
                                                        type="button"
                                                        className="cp-upload"
                                                        disabled={!canUpload || Boolean(checkpointSaving)}
                                                        onClick={() => openCheckpointEditor(checkpoint)}
                                                        title={
                                                            approved
                                                                ? 'تم اعتماد هذه المرحلة'
                                                                : renderUnlocked
                                                                    ? 'بدأت مرحلة الـ Render'
                                                                    : ''
                                                        }
                                                    >
                                                        {file.url ? 'رفع نسخة جديدة' : 'رفع التصميم'}
                                                    </button>

                                                    {checkpoint.revisionNote && !approved && (
                                                        <div className="cp-comment">
                                                            <span>تعليق المراجع: التعديل المطلوب</span>
                                                            <p dir="auto">{checkpoint.revisionNote}</p>
                                                        </div>
                                                    )}

                                                </div>

                                            </div>
                                        );
                                    })}

                                </div>

                                <div className="cp-footer-note">
                                    {renderUnlocked
                                        ? 'بدأت مرحلة الـ Render ✓'
                                        : allApproved
                                            ? 'كل الـ Checkpoints معتمدة. بانتظار بدء الـ Render من المدير أو المنسق.'
                                            : 'بعد اعتماد كل الـ Checkpoints يبدأ المدير أو المنسق مرحلة الـ Render.'}
                                </div>
                            </>
                        )}

                    </section>
                )}


                {/* =================================================
                    Render (main project designer only)
                ================================================= */}

                {canEditProject && (
                    <section className="files-card">

                        <div className="section-title-block">
                            <h2>Render</h2>
                            <p>ارفع ملف الـ Render النهائي (أي نوع ملف).</p>
                        </div>

                        {!renderUnlocked ? (

                            <div className="locked-box">
                                <div>🔒</div>
                                <h3>مرحلة الـ Render لم تبدأ بعد</h3>
                                <p>
                                    سيظهر هنا رفع الملف عندما يعتمد المدير أو المنسق كل الـ Checkpoints
                                    ويضغط Start Render.
                                </p>
                            </div>

                        ) : (

                            <>
                                <form onSubmit={saveRender}>

                                    <div className="form-grid">

                                        <div className="form-group full">
                                            <label htmlFor="renderFile">ملف الـ Render</label>

                                            <FilePicker
                                                id="renderFile"
                                                file={renderFile}
                                                onChange={(file) => {
                                                    setRenderFile(file);
                                                    setUploadProgress(0);
                                                }}
                                                busy={saving}
                                                progress={uploadProgress}
                                            />
                                        </div>

                                        <div className="form-group">
                                            <label>أو رابط ملف (اختياري)</label>

                                            <input
                                                type="url"
                                                value={renderForm.renderFileLink}
                                                onChange={(event) =>
                                                    setRenderForm((previous) => ({
                                                        ...previous,
                                                        renderFileLink: event.target.value
                                                    }))
                                                }
                                                placeholder="https://..."
                                                dir="ltr"
                                                disabled={saving || Boolean(renderFile)}
                                            />
                                        </div>

                                        <div className="form-group">
                                            <label>اسم الملف</label>

                                            <input
                                                type="text"
                                                value={renderForm.renderFileName}
                                                onChange={(event) =>
                                                    setRenderForm((previous) => ({
                                                        ...previous,
                                                        renderFileName: event.target.value
                                                    }))
                                                }
                                                placeholder="render-file"
                                                disabled={saving || Boolean(renderFile)}
                                            />
                                        </div>

                                    </div>

                                    <div className="form-actions">
                                        <button type="submit" className="save-button" disabled={saving}>
                                            {saving ? 'جاري الرفع...' : 'رفع وحفظ الـ Render'}
                                        </button>
                                    </div>

                                </form>

                                <div className="current-file-block">
                                    <h4>الملف الحالي</h4>

                                    <div className="file-field-body">
                                        <FileBlock
                                            url={project.renderFileLink}
                                            name={project.renderFileName}
                                            emptyText="لم يتم رفع ملف Render بعد."
                                            openText="فتح ملف الـ Render"
                                        />
                                    </div>
                                </div>
                            </>
                        )}

                    </section>
                )}


                {/* =================================================
                    Presentation (presentation designer only)
                ================================================= */}

                {canEditPresentation && (
                    <section className="files-card">

                        <div className="section-title-block">
                            <h2>Presentation</h2>
                            <p>حمّل ملف الـ Render، ثم ارفع ملف العرض التقديمي وأضف ملاحظاتك.</p>
                        </div>

                        <div className="current-file-block first">
                            <h4>ملف الـ Render (للتحميل)</h4>

                            <div className="file-field-body">
                                <FileBlock
                                    url={project.renderFileLink}
                                    name={project.renderFileName}
                                    emptyText="لم يرفع مصمم المشروع ملف الـ Render بعد."
                                    openText="فتح ملف الـ Render"
                                />
                            </div>
                        </div>

                        <form onSubmit={savePresentation}>

                            <div className="form-grid">

                                <div className="form-group full">
                                    <label htmlFor="presentationFile">ملف العرض التقديمي</label>

                                    <FilePicker
                                        id="presentationFile"
                                        file={presentationFile}
                                        onChange={(file) => {
                                            setPresentationFile(file);
                                            setUploadProgress(0);
                                        }}
                                        busy={saving}
                                        progress={uploadProgress}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>أو رابط ملف (اختياري)</label>

                                    <input
                                        type="url"
                                        value={presentationForm.presentationFileLink}
                                        onChange={(event) =>
                                            setPresentationForm((previous) => ({
                                                ...previous,
                                                presentationFileLink: event.target.value
                                            }))
                                        }
                                        placeholder="https://..."
                                        dir="ltr"
                                        disabled={saving || Boolean(presentationFile)}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>اسم الملف</label>

                                    <input
                                        type="text"
                                        value={presentationForm.presentationFileName}
                                        onChange={(event) =>
                                            setPresentationForm((previous) => ({
                                                ...previous,
                                                presentationFileName: event.target.value
                                            }))
                                        }
                                        placeholder="presentation"
                                        disabled={saving || Boolean(presentationFile)}
                                    />
                                </div>

                                <div className="form-group full">
                                    <label>ملاحظات مقدم العرض</label>

                                    <textarea
                                        value={presentationForm.presenterNote}
                                        onChange={(event) =>
                                            setPresentationForm((previous) => ({
                                                ...previous,
                                                presenterNote: event.target.value
                                            }))
                                        }
                                        rows={5}
                                        placeholder="اكتب ملاحظات العرض..."
                                        disabled={saving}
                                    />
                                </div>

                            </div>

                            <div className="form-actions">
                                <button type="submit" className="save-button" disabled={saving}>
                                    {saving ? 'جاري الرفع...' : 'رفع وحفظ العرض'}
                                </button>
                            </div>

                        </form>

                        <div className="current-file-block">
                            <h4>ملف العرض الحالي</h4>

                            <div className="file-field-body">
                                <FileBlock
                                    url={project.presentationFileLink}
                                    name={project.presentationFileName}
                                    emptyText="لم يتم رفع ملف عرض بعد."
                                    openText="فتح العرض التقديمي"
                                />
                            </div>
                        </div>

                        {presentation && (
                            <div className="presentation-status">
                                <span>حالة العرض:</span>
                                <strong>
                                    {project.isPresentationApproved
                                        ? 'تم اعتماد العرض'
                                        : 'لم يتم اعتماد العرض بعد'}
                                </strong>
                            </div>
                        )}

                    </section>
                )}

            </main>


            {/* =====================================================
                Checkpoint upload modal
            ===================================================== */}

            {checkpointModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={closeCheckpointEditor}
                >

                    <div
                        className="modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="modal-header">

                            <div>
                                <h2>رفع تصميم الـ Checkpoint</h2>
                                <p dir="auto">
                                    {checkpointModal.title || checkpointModal.name || 'Checkpoint'}
                                </p>
                            </div>

                            <button
                                type="button"
                                onClick={closeCheckpointEditor}
                                disabled={Boolean(checkpointSaving)}
                            >
                                ×
                            </button>

                        </div>

                        {checkpointModal.revisionNote && (
                            <div className="cp-comment in-modal">
                                <span>تعليق المراجع: التعديل المطلوب</span>
                                <p dir="auto">{checkpointModal.revisionNote}</p>
                            </div>
                        )}

                        <form onSubmit={saveCheckpoint}>

                            <div className="form-group">
                                <label htmlFor="checkpointFile">ملف التصميم</label>

                                <FilePicker
                                    id="checkpointFile"
                                    file={checkpointFile}
                                    onChange={(file) => {
                                        setCheckpointFile(file);
                                        setUploadProgress(0);
                                    }}
                                    busy={Boolean(checkpointSaving)}
                                    progress={uploadProgress}
                                />
                            </div>

                            <div className="form-group">
                                <label>أو رابط ملف (اختياري)</label>

                                <input
                                    type="url"
                                    value={checkpointForm.fileUrl}
                                    onChange={(event) =>
                                        setCheckpointForm((previous) => ({
                                            ...previous,
                                            fileUrl: event.target.value
                                        }))
                                    }
                                    placeholder="https://..."
                                    dir="ltr"
                                    disabled={Boolean(checkpointSaving) || Boolean(checkpointFile)}
                                />
                            </div>

                            <div className="form-group">
                                <label>اسم الملف</label>

                                <input
                                    type="text"
                                    value={checkpointForm.fileName}
                                    onChange={(event) =>
                                        setCheckpointForm((previous) => ({
                                            ...previous,
                                            fileName: event.target.value
                                        }))
                                    }
                                    disabled={Boolean(checkpointSaving) || Boolean(checkpointFile)}
                                />
                            </div>

                            <div className="modal-actions">

                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={Boolean(checkpointSaving)}
                                    onClick={closeCheckpointEditor}
                                >
                                    إلغاء
                                </button>

                                <button
                                    type="submit"
                                    className="save-button"
                                    disabled={Boolean(checkpointSaving)}
                                >
                                    {checkpointSaving
                                        ? 'جاري الرفع...'
                                        : 'رفع وإرسال للمراجعة'}
                                </button>

                            </div>

                        </form>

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

                .header-actions { display: flex; align-items: center; gap: 10px; }

                .role-badge {
                    display: inline-flex;
                    align-items: center;
                    min-height: 43px;
                    padding: 0 15px;
                    border: 1px solid #cbd5e1;
                    border-radius: 11px;
                    background: #ffffff;
                    color: #334155;
                    font-size: 12px;
                    font-weight: 800;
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
                .success-alert { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
                .render-alert { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; }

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

                .side-note {
                    margin: 0;
                    padding: 10px 12px;
                    border-radius: 9px;
                    background: #f8fafc;
                    color: #64748b;
                    font-size: 11px;
                    line-height: 1.7;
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

                /* Rows: [title | design | actions] — left to right */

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

                .cp-quick-input { display: none; }

                .cp-quick-upload {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 6px;
                    margin-top: 4px;
                    padding: 9px 16px;
                    border-radius: 9px;
                    background: #111827;
                    color: #ffffff;
                    cursor: pointer;
                    font-size: 11px;
                    font-weight: 800;
                    transition: 0.2s;
                }

                .cp-quick-upload:hover { background: #000000; }

                .cp-quick-upload.disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                    pointer-events: none;
                }

                .cp-actions-box { display: flex; flex-direction: column; gap: 10px; justify-content: center; }

                .cp-upload {
                    min-height: 40px;
                    border: none;
                    border-radius: 10px;
                    background: #111827;
                    color: #ffffff;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 900;
                    cursor: pointer;
                }

                .cp-upload:hover:not(:disabled) { background: #000000; }
                .cp-upload:disabled { opacity: 0.45; cursor: not-allowed; }

                .cp-comment {
                    padding: 10px 11px;
                    border: 1px solid #fde68a;
                    border-radius: 10px;
                    background: #fffbeb;
                }

                .cp-comment.in-modal { margin-bottom: 16px; }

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

                .cp-footer-note {
                    margin-top: 20px;
                    padding-top: 18px;
                    border-top: 1px solid #e2e8f0;
                    color: #94a3b8;
                    font-size: 12px;
                    text-align: center;
                }

                /* =============================================
                   Files / Render / Presentation
                ============================================= */

                .files-card { margin-top: 22px; padding: 23px; }

                .section-title-block { margin-bottom: 17px; }
                .section-title-block h2 { margin: 0 0 5px; font-size: 19px; font-weight: 900; direction: ltr; text-align: right; }
                .section-title-block p { margin: 0; color: #64748b; font-size: 12px; }

                .locked-box {
                    text-align: center;
                    padding: 45px 20px;
                    background: #f8fafc;
                    border: 1px dashed #cbd5e1;
                    border-radius: 13px;
                }

                .locked-box > div { font-size: 34px; margin-bottom: 8px; }
                .locked-box h3 { margin: 0 0 6px; font-size: 15px; color: #334155; }
                .locked-box p { margin: 0; color: #64748b; font-size: 12px; line-height: 1.8; }

                .form-grid {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 15px;
                }

                .form-group { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
                .form-group.full { grid-column: 1 / -1; }

                .form-group label { color: #334155; font-size: 12px; font-weight: 800; }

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

                .form-group input[type="url"],
                .form-group input[type="text"] { min-height: 44px; padding: 0 12px; }
                .form-group textarea { padding: 11px 12px; resize: vertical; line-height: 1.7; }

                .form-group input:focus,
                .form-group textarea:focus {
                    border-color: #64748b;
                    box-shadow: 0 0 0 3px rgba(100, 116, 139, 0.1);
                }

                .form-group input:disabled,
                .form-group textarea:disabled { background: #f8fafc; opacity: 0.7; cursor: not-allowed; }

                .file-picker { display: flex; flex-direction: column; gap: 7px; }
                .file-picker input[type="file"] { padding: 9px; cursor: pointer; }

                .selected-file { color: #64748b; font-size: 10px; overflow-wrap: anywhere; }

                .file-limit-hint { color: #94a3b8; font-size: 10px; line-height: 1.6; }

                .upload-progress > div {
                    display: flex;
                    justify-content: space-between;
                    margin-bottom: 6px;
                    color: #475569;
                    font-size: 10px;
                }

                .upload-progress progress { width: 100%; height: 7px; accent-color: #2563eb; }

                .form-actions { display: flex; justify-content: flex-start; margin-top: 18px; }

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

                .current-file-block { margin-top: 22px; padding-top: 18px; border-top: 1px solid #eef2f7; }
                .current-file-block.first { margin-top: 0; margin-bottom: 22px; padding-top: 0; border-top: 0; }
                .current-file-block h4 { margin: 0 0 10px; font-size: 12px; color: #64748b; }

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
                    background: #f8fafc;
                    color: #94a3b8;
                    font-size: 11px;
                    line-height: 1.8;
                    text-align: center;
                }

                .presentation-status {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    margin-top: 18px;
                    padding: 13px;
                    background: #f8fafc;
                    border-radius: 10px;
                    font-size: 11px;
                }

                .presentation-status span { color: #94a3b8; }
                .presentation-status strong { color: #334155; }

                /* =============================================
                   Modal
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
                    width: min(520px, 100%);
                    max-height: calc(100vh - 40px);
                    overflow-y: auto;
                    background: #ffffff;
                    border-radius: 18px;
                    padding: 22px;
                    box-shadow: 0 25px 70px rgba(15, 23, 42, 0.25);
                }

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

                .modal .form-group { margin-bottom: 14px; }

                .modal-actions {
                    display: flex;
                    justify-content: flex-start;
                    gap: 8px;
                    margin-top: 20px;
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
                    .form-grid,
                    .side-column { grid-template-columns: 1fr; }

                    .form-group.full { grid-column: auto; }
                }

                @media (max-width: 450px) {
                    .main-card,
                    .files-card,
                    .cp-card,
                    .side-card { padding: 17px; }

                    .role-badge { width: 100%; justify-content: center; }
                }

            `}</style>

        </div>
    );
}