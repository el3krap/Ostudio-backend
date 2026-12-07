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

function formatBytes(bytes) {
    const size = Number(bytes) || 0;

    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;

    return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function getStatusLabel(status) {
    switch (status) {
        case 'completed':
        case 'complete':
        case 'done':
            return 'مكتمل';

        case 'in-progress':
        case 'in_progress':
        case 'progress':
            return 'قيد التنفيذ';

        case 'pending':
            return 'معلق';

        default:
            return status || 'غير محدد';
    }
}

function getStatusClass(status) {
    switch (status) {
        case 'completed':
        case 'complete':
        case 'done':
            return 'status-completed';

        case 'in-progress':
        case 'in_progress':
        case 'progress':
            return 'status-progress';

        case 'pending':
            return 'status-pending';

        default:
            return 'status-default';
    }
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

function isImageFile(url, name) {
    const pattern = /\.(png|jpe?g|gif|webp|svg|bmp|avif)(\?.*)?$/i;

    return pattern.test(String(name || '')) || pattern.test(String(url || ''));
}

/** يفصل رابط ملف الـ Brief عن نصه */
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

function getCheckpointTitle(checkpoint) {
    return (
        checkpoint?.title ||
        checkpoint?.name ||
        `Checkpoint ${getCheckpointId(checkpoint)}`
    );
}

function getCheckpointFile(checkpoint) {
    return {
        url: checkpoint?.fileUrl || checkpoint?.imageLink || '',
        name: checkpoint?.fileName || ''
    };
}

function isCheckpointCompleted(checkpoint) {
    return Boolean(
        checkpoint?.reviewStatus === 'approved' ||
        checkpoint?.status === 'approved' ||
        checkpoint?.isCompleted
    );
}

/** approved | revision | review | waiting */
function getCheckpointState(checkpoint) {
    if (isCheckpointCompleted(checkpoint)) return 'approved';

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
    review: 'بانتظار مراجعة المنسق',
    waiting: 'بانتظار رفع التصميم'
};

function getAssignmentType(project, user) {
    if (!project || !user) {
        return 'assigned';
    }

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
        userId &&
        mainDesignerId &&
        String(userId) === String(mainDesignerId)
    );

    const isPresenter = Boolean(
        userId &&
        presenterId &&
        String(userId) === String(presenterId)
    );

    if (isMain && isPresenter) return 'both';
    if (isMain) return 'main';
    if (isPresenter) return 'presentation';

    return 'assigned';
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

function FilePreview({ url, name, emptyText }) {
    if (!url) {
        return <div className="file-empty">{emptyText}</div>;
    }

    return (
        <div className="file-current">

            {isImageFile(url, name) && (
                <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="file-current-image"
                >
                    <img src={url} alt={name || 'الملف'} />
                </a>
            )}

            <a
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="file-current-link"
            >
                <span dir="auto">{name || 'فتح الملف'}</span>
                <b>↗</b>
            </a>

        </div>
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

    const [activeTab, setActiveTab] = useState('overview');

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

    const verifyUser = useCallback(() => {
        const currentUser = getCurrentUser();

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

            const currentUser = verifyUser();

            if (!currentUser) return;

            if (!projectId) {
                setError('معرف المشروع غير موجود.');
                return;
            }

            const [
                projectResponse,
                checkpointsResponse
            ] = await Promise.all([
                getMyProject(projectId),
                getProjectCheckpoints(projectId).catch(() => [])
            ]);

            const projectData = projectResponse;

            if (!projectData) {
                setError('لم يتم العثور على المشروع.');
                return;
            }

            setProject(projectData);

            setCheckpoints(
                Array.isArray(checkpointsResponse)
                    ? checkpointsResponse
                    : []
            );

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

            /*
             * Presentation is optional.
             * If the endpoint is not available or the Designer is not
             * the presenter, the main project data remains usable.
             */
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
        assignmentType === 'main' ||
        assignmentType === 'both';

    const canEditPresentation =
        assignmentType === 'presentation' ||
        assignmentType === 'both';

    // The Coordinator pressed "Start Render"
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

            setSuccess('تم رفع التصميم وإرساله للمنسق للمراجعة.');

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

            setSuccess('تم رفع التصميم وإرساله للمنسق للمراجعة.');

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
            setError('ليس لديك صلاحية تعديل بيانات الـ Render لهذا المشروع.');
            return;
        }

        if (!renderUnlocked) {
            setError('لم يبدأ المنسق مرحلة الـ Render بعد.');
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

            setSuccess('تم حفظ بيانات العرض التقديمي بنجاح.');
        } catch (err) {
            console.error('Presentation update error:', err);

            setError(err?.message || 'تعذر حفظ بيانات العرض التقديمي.');
        } finally {
            setSaving(false);
        }
    };


    /* =====================================================
       Logout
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
            <div className="designer-project-page">

                <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

                <main className="project-container">

                    <div className="error-page">

                        <div className="error-page-icon">📁</div>

                        <h2>المشروع غير موجود</h2>

                        <p>
                            لم يتم العثور على المشروع أو ليس لديك صلاحية الوصول إليه.
                        </p>

                        <button
                            type="button"
                            onClick={() => navigate('/designer/dashboard')}
                        >
                            العودة للوحة التحكم
                        </button>

                    </div>

                </main>

                <style>{pageStyles}</style>

            </div>
        );
    }


    /* =====================================================
       Derived
    ===================================================== */

    const briefInfo = getBriefInfo(project);

    const approvedCount = checkpoints.filter(isCheckpointCompleted).length;

    const showRenderBanner =
        canEditProject &&
        renderUnlocked &&
        !project?.renderFileLink &&
        activeTab !== 'render';


    /* =====================================================
       Render Page
    ===================================================== */

    return (
        <div className="designer-project-page">

            <Navbar user={user} onLogout={handleLogout} title="OSTUDIO" />

            <main className="project-container">

                {/* Back — far left, arrow pointing left */}

                <div className="back-row">
                    <button
                        type="button"
                        className="back-button"
                        onClick={() => navigate('/designer/dashboard')}
                    >
                        <span>العودة للمشاريع</span>
                        <span aria-hidden="true">←</span>
                    </button>
                </div>


                {/* Header */}

                <section className="project-header">

                    <div className="project-header-main">

                        <div className="project-icon">📁</div>

                        <div>

                            <div className="project-kicker">DESIGNER PROJECT</div>

                            <h1>{getProjectName(project)}</h1>

                            <div className="header-meta">

                                <span
                                    className={`status-badge ${getStatusClass(
                                        project?.status
                                    )}`}
                                >
                                    {getStatusLabel(project?.status)}
                                </span>

                                <span>
                                    📅 البداية: {formatDate(project?.startDate)}
                                </span>

                                <span>
                                    ⏰ الموعد النهائي: {formatDate(project?.deadline)}
                                </span>

                            </div>

                        </div>

                    </div>


                    <div className="assignment-card">

                        <span>مهمتك في المشروع</span>

                        <strong>
                            {assignmentType === 'main'
                                ? 'مصمم المشروع'
                                : assignmentType === 'presentation'
                                    ? 'مصمم العرض'
                                    : assignmentType === 'both'
                                        ? 'مصمم المشروع والعرض'
                                        : 'مصمم'}
                        </strong>

                    </div>

                </section>


                {/* Alerts */}

                {error && (
                    <div className="alert error-alert">
                        <span>⚠️</span>
                        <div>{error}</div>
                        <button type="button" onClick={() => setError('')}>×</button>
                    </div>
                )}

                {success && (
                    <div className="alert success-alert">
                        <span>✓</span>
                        <div>{success}</div>
                        <button type="button" onClick={() => setSuccess('')}>×</button>
                    </div>
                )}

                {/* Render started notice */}

                {showRenderBanner && (
                    <div className="alert render-alert">

                        <span>🎬</span>

                        <div>
                            بدأ المنسق مرحلة الـ Render. ابدأ العمل وارفع الملف النهائي.
                        </div>

                        <button
                            type="button"
                            className="render-alert-button"
                            onClick={() => setActiveTab('render')}
                        >
                            فتح تبويب Render
                        </button>

                    </div>
                )}


                {/* Tabs */}

                <div className="tabs">

                    <button
                        type="button"
                        className={activeTab === 'overview' ? 'active' : ''}
                        onClick={() => setActiveTab('overview')}
                    >
                        نظرة عامة
                    </button>

                    <button
                        type="button"
                        className={activeTab === 'checkpoints' ? 'active' : ''}
                        onClick={() => setActiveTab('checkpoints')}
                    >
                        Checkpoints
                        <span>{checkpoints.length}</span>
                    </button>

                    {canEditProject && (
                        <button
                            type="button"
                            className={activeTab === 'render' ? 'active' : ''}
                            onClick={() => setActiveTab('render')}
                        >
                            Render
                            {renderUnlocked && !project?.renderFileLink && (
                                <i className="tab-dot" aria-hidden="true" />
                            )}
                        </button>
                    )}

                    {canEditPresentation && (
                        <button
                            type="button"
                            className={activeTab === 'presentation' ? 'active' : ''}
                            onClick={() => setActiveTab('presentation')}
                        >
                            Presentation
                        </button>
                    )}

                </div>


                {/* ===============================================
                    Overview
                =============================================== */}

                {activeTab === 'overview' && (
                    <div className="tab-content">

                        <div className="two-column">

                            <section className="panel">

                                <div className="panel-header">
                                    <div>
                                        <h2>بيانات المشروع</h2>
                                        <p>المعلومات الأساسية للمشروع.</p>
                                    </div>
                                </div>

                                <div className="details-list">

                                    <div className="detail-item">
                                        <span>اسم المشروع</span>
                                        <strong>{getProjectName(project)}</strong>
                                    </div>

                                    <div className="detail-item">

                                        <span>Brief</span>

                                        {briefInfo.text && <p>{briefInfo.text}</p>}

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
                                            !briefInfo.text && <strong>غير متوفر</strong>
                                        )}

                                    </div>

                                    <div className="detail-item">
                                        <span>الوصف</span>
                                        <p>{project?.description || 'لا يوجد وصف.'}</p>
                                    </div>

                                    <div className="detail-item">
                                        <span>ملاحظات المدير</span>
                                        <p>{project?.managerNotes || 'لا توجد ملاحظات.'}</p>
                                    </div>

                                    <div className="detail-item">
                                        <span>ملاحظات الـ Coordinator</span>
                                        <p>{project?.coordinatorNotes || 'لا توجد ملاحظات.'}</p>
                                    </div>

                                </div>

                            </section>


                            <section className="panel">

                                <div className="panel-header">
                                    <div>
                                        <h2>حالة المشروع</h2>
                                        <p>متابعة حالة تنفيذ المشروع.</p>
                                    </div>
                                </div>

                                <div className="large-status">
                                    <span
                                        className={`status-badge ${getStatusClass(
                                            project?.status
                                        )}`}
                                    >
                                        {getStatusLabel(project?.status)}
                                    </span>
                                </div>

                                <p className="permission-note">
                                    تغيير حالة المشروع وإنهاؤه من صلاحيات الـ Coordinator.
                                </p>

                                <div className="date-grid">

                                    <div>
                                        <span>تاريخ البداية</span>
                                        <strong>{formatDate(project?.startDate)}</strong>
                                    </div>

                                    <div>
                                        <span>Deadline</span>
                                        <strong>{formatDate(project?.deadline)}</strong>
                                    </div>

                                </div>

                            </section>

                        </div>


                        <section className="panel">

                            <div className="panel-header">
                                <div>
                                    <h2>فريق المشروع</h2>
                                    <p>الأشخاص المسؤولون عن المشروع والعرض.</p>
                                </div>
                            </div>

                            <div className="people-grid">

                                <div className="person-card">
                                    <div className="person-avatar">👨‍🎨</div>
                                    <div>
                                        <span>مصمم المشروع</span>
                                        <strong>
                                            {project?.assignedDesignerName ||
                                                project?.assignedDesigner?.name ||
                                                'غير محدد'}
                                        </strong>
                                    </div>
                                </div>

                                <div className="person-card">
                                    <div className="person-avatar">🖥️</div>
                                    <div>
                                        <span>مصمم العرض</span>
                                        <strong>
                                            {project?.assignedPresenterName ||
                                                project?.assignedPresenter?.name ||
                                                'غير محدد'}
                                        </strong>
                                    </div>
                                </div>

                            </div>

                        </section>

                    </div>
                )}


                {/* ===============================================
                    Checkpoints
                =============================================== */}

                {activeTab === 'checkpoints' && (
                    <div className="tab-content">

                        <section className="panel">

                            <div className="panel-header">

                                <div>
                                    <h2>Checkpoints</h2>
                                    <p>
                                        ارفع تصميم كل مرحلة، وتابع اعتماد المنسق أو التعديلات المطلوبة.
                                    </p>
                                </div>

                                <div className="checkpoint-progress">
                                    <strong>
                                        {approvedCount}/{checkpoints.length}
                                    </strong>
                                    <span>معتمدة</span>
                                </div>

                            </div>


                            {checkpoints.length === 0 ? (

                                <div className="empty-inline">
                                    <div>📋</div>
                                    <h3>لا توجد Checkpoints</h3>
                                    <p>لم يضف المنسق مراحل للمشروع حتى الآن.</p>
                                </div>

                            ) : (

                                <div className="cp-list">

                                    {checkpoints.map((checkpoint, index) => {

                                        const checkpointId = getCheckpointId(checkpoint);
                                        const state = getCheckpointState(checkpoint);
                                        const approved = state === 'approved';
                                        const file = getCheckpointFile(checkpoint);
                                        const canUpload =
                                            canEditProject &&
                                            !approved &&
                                            !renderUnlocked;

                                        return (
                                            <div
                                                className={`cp-item state-${state}`}
                                                key={checkpointId || index}
                                            >

                                                {/* Title + state */}

                                                <div className="cp-info">

                                                    <div className="cp-title-row">

                                                        <span className="cp-index">{index + 1}</span>

                                                        <h3 dir="auto">
                                                            {getCheckpointTitle(checkpoint)}
                                                        </h3>

                                                        <span className={`cp-state ${state}`}>
                                                            {CHECKPOINT_STATE_LABELS[state]}
                                                        </span>

                                                    </div>

                                                    {checkpoint?.note && (
                                                        <p dir="auto">{checkpoint.note}</p>
                                                    )}

                                                </div>

                                                {/* Design */}

                                                <div className={`cp-design ${approved ? 'approved' : ''}`}>

                                                    {approved && (
                                                        <span className="cp-approved-mark" title="تم اعتماد التصميم">
                                                            ✓
                                                        </span>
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
                                                                    alt={getCheckpointTitle(checkpoint)}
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
                                                                <strong dir="auto">
                                                                    {file.name || 'ملف التصميم'}
                                                                </strong>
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
                                                                        id={`quick-upload-${checkpointId || index}`}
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
                                                                        htmlFor={`quick-upload-${checkpointId || index}`}
                                                                        className={`cp-quick-upload ${
                                                                            checkpointSaving ? 'disabled' : ''
                                                                        }`}
                                                                    >
                                                                        {String(checkpointSaving) === String(checkpointId)
                                                                            ? `جاري الرفع... ${uploadProgress}%`
                                                                            : '📁 رفع صورة من الجهاز'}
                                                                    </label>
                                                                </>
                                                            )}
                                                        </div>
                                                    )}

                                                </div>

                                                {/* Comment + Upload */}

                                                <div className="cp-actions">

                                                    {checkpoint?.revisionNote && !approved && (
                                                        <div className="cp-comment">
                                                            <span>تعليق المنسق: التعديل المطلوب</span>
                                                            <p dir="auto">{checkpoint.revisionNote}</p>
                                                        </div>
                                                    )}

                                                    {canEditProject && (
                                                        <button
                                                            type="button"
                                                            className="edit-checkpoint"
                                                            disabled={!canUpload}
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
                                                    )}

                                                </div>

                                            </div>
                                        );
                                    })}

                                </div>
                            )}

                        </section>

                    </div>
                )}


                {/* ===============================================
                    Render
                =============================================== */}

                {activeTab === 'render' && canEditProject && (
                    <div className="tab-content">

                        <section className="panel">

                            <div className="panel-header">

                                <div>
                                    <h2>Render</h2>
                                    <p>ارفع ملف الـ Render النهائي (أي نوع ملف).</p>
                                </div>

                                <span
                                    className={`status-badge ${getStatusClass(
                                        renderForm.renderStatus
                                    )}`}
                                >
                                    {renderForm.renderStatus
                                        ? getStatusLabel(renderForm.renderStatus)
                                        : 'غير محدد'}
                                </span>

                            </div>

                            {!renderUnlocked ? (

                                <div className="locked-box">

                                    <div>🔒</div>

                                    <h3>مرحلة الـ Render لم تبدأ بعد</h3>

                                    <p>
                                        سيظهر هنا رفع الملف عندما يعتمد المنسق كل الـ Checkpoints
                                        ويضغط Start Render.
                                    </p>

                                </div>

                            ) : (

                                <>
                                    <form onSubmit={saveRender}>

                                        <div className="form-grid">

                                            <div className="form-group full">
                                                <label htmlFor="renderFile">
                                                    ملف الـ Render
                                                </label>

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

                                            <div className="form-group full">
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

                                            <div className="form-group">
                                                <label>الحالة</label>

                                                <select
                                                    value={renderForm.renderStatus}
                                                    disabled
                                                    aria-label="حالة الـ Render يحددها الـ Coordinator"
                                                >
                                                    <option value="">غير محدد</option>
                                                    <option value="pending">معلقة</option>
                                                    <option value="in-progress">قيد التنفيذ</option>
                                                    <option value="completed">مكتملة</option>
                                                </select>
                                            </div>

                                        </div>

                                        <div className="form-actions">
                                            <button type="submit" disabled={saving}>
                                                {saving ? 'جاري الرفع...' : 'رفع وحفظ الـ Render'}
                                            </button>
                                        </div>

                                    </form>

                                    <div className="current-file-block">
                                        <h4>الملف الحالي</h4>

                                        <FilePreview
                                            url={project?.renderFileLink}
                                            name={project?.renderFileName}
                                            emptyText="لم يتم رفع ملف Render بعد."
                                        />
                                    </div>
                                </>
                            )}

                            <p className="permission-note">
                                حالة الـ Render ومراجعته من صلاحيات الـ Coordinator.
                            </p>

                        </section>

                    </div>
                )}


                {/* ===============================================
                    Presentation
                =============================================== */}

                {activeTab === 'presentation' && canEditPresentation && (
                    <div className="tab-content">

                        <section className="panel">

                            <div className="panel-header">

                                <div>
                                    <h2>Presentation</h2>
                                    <p>ارفع ملف العرض التقديمي (أي نوع ملف) وأضف ملاحظاتك.</p>
                                </div>

                                <span className="assignment-label">مصمم العرض</span>

                            </div>

                            <form onSubmit={savePresentation}>

                                <div className="form-grid">

                                    <div className="form-group full">
                                        <label htmlFor="presentationFile">
                                            ملف العرض التقديمي
                                        </label>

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

                                    <div className="form-group full">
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

                                    <div className="form-group full">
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
                                            rows={6}
                                            placeholder="اكتب ملاحظات العرض..."
                                            disabled={saving}
                                        />
                                    </div>

                                </div>

                                <div className="form-actions">
                                    <button type="submit" disabled={saving}>
                                        {saving ? 'جاري الرفع...' : 'رفع وحفظ العرض'}
                                    </button>
                                </div>

                            </form>

                            <div className="current-file-block">
                                <h4>ملف الـ Render (للتحميل)</h4>

                                <FilePreview
                                    url={project?.renderFileLink}
                                    name={project?.renderFileName}
                                    emptyText="لم يرفع المصمم ملف Render بعد."
                                />
                            </div>

                            <div className="current-file-block">
                                <h4>الملف الحالي</h4>

                                <FilePreview
                                    url={project?.presentationFileLink}
                                    name={project?.presentationFileName}
                                    emptyText="لم يتم رفع ملف عرض بعد."
                                />
                            </div>

                            {presentation && (
                                <div className="presentation-status">
                                    <span>حالة العرض:</span>
                                    <strong>
                                        {project?.isPresentationApproved
                                            ? 'تم اعتماد العرض'
                                            : 'لم يتم اعتماد العرض بعد'}
                                    </strong>
                                </div>
                            )}

                        </section>

                    </div>
                )}

            </main>


            {/* =================================================
                Checkpoint upload modal
            ================================================= */}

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
                                <p dir="auto">{getCheckpointTitle(checkpointModal)}</p>
                            </div>

                            <button
                                type="button"
                                onClick={closeCheckpointEditor}
                                disabled={Boolean(checkpointSaving)}
                            >
                                ×
                            </button>

                        </div>

                        {checkpointModal?.revisionNote && (
                            <div className="cp-comment in-modal">
                                <span>تعليق المنسق: التعديل المطلوب</span>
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
                                        : 'رفع وإرسال للمنسق'}
                                </button>

                            </div>

                        </form>

                    </div>

                </div>
            )}

            <style>{pageStyles}</style>

        </div>
    );
}


/* =========================================================
   Styles
========================================================= */

const pageStyles = `

    * { box-sizing: border-box; }

    .designer-project-page {
        min-height: 100vh;
        background: #f5f7fb;
        color: #172033;
        direction: rtl;
    }

    .project-container {
        width: min(1400px, calc(100% - 48px));
        margin: 0 auto;
        padding: 100px 0 60px;
    }

    /* Back — far left */

    .back-row {
        display: flex;
        justify-content: flex-end; /* RTL: flex-end = far left */
        margin-bottom: 14px;
    }

    .back-button {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        border: 0;
        background: transparent;
        color: #64748b;
        cursor: pointer;
        padding: 6px 0;
        font-family: inherit;
        font-size: 13px;
        font-weight: 800;
    }

    .back-button:hover { color: #111827; }
    .back-button span:last-child { font-size: 17px; line-height: 1; }

    /* Header */

    .project-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 25px;
        background: #ffffff;
        border: 1px solid #e8edf4;
        border-radius: 20px;
        padding: 25px;
        margin-bottom: 18px;
        box-shadow: 0 8px 28px rgba(15, 23, 42, 0.035);
    }

    .project-header-main { display: flex; align-items: center; gap: 16px; min-width: 0; }

    .project-icon {
        width: 58px;
        height: 58px;
        border-radius: 16px;
        background: #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 27px;
        flex-shrink: 0;
    }

    .project-kicker {
        color: #94a3b8;
        font-size: 10px;
        font-weight: 900;
        letter-spacing: 1.5px;
        margin-bottom: 5px;
        direction: ltr;
    }

    .project-header h1 { margin: 0; font-size: 28px; font-weight: 900; color: #111827; }

    .header-meta {
        display: flex;
        align-items: center;
        gap: 15px;
        flex-wrap: wrap;
        margin-top: 10px;
        color: #64748b;
        font-size: 11px;
    }

    .assignment-card {
        min-width: 190px;
        border: 1px solid #e2e8f0;
        border-radius: 13px;
        padding: 13px 16px;
        background: #f8fafc;
    }

    .assignment-card span { display: block; color: #94a3b8; font-size: 10px; margin-bottom: 5px; }
    .assignment-card strong { color: #334155; font-size: 13px; }

    /* Status */

    .status-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 999px;
        padding: 5px 10px;
        font-size: 10px;
        font-weight: 900;
        white-space: nowrap;
    }

    .status-completed { background: #dcfce7; color: #166534; }
    .status-progress { background: #dbeafe; color: #1d4ed8; }
    .status-pending { background: #fef3c7; color: #92400e; }
    .status-default { background: #f1f5f9; color: #475569; }

    /* Alerts */

    .alert {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 13px 15px;
        border-radius: 12px;
        margin-bottom: 16px;
        font-size: 13px;
    }

    .alert > div { flex: 1; }

    .alert button {
        border: 0;
        background: transparent;
        cursor: pointer;
        font-size: 19px;
    }

    .error-alert { background: #fff1f2; border: 1px solid #fecdd3; color: #9f1239; }
    .success-alert { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
    .render-alert { background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; font-weight: 700; }

    .alert .render-alert-button {
        background: #1d4ed8;
        color: #ffffff;
        border-radius: 8px;
        padding: 8px 12px;
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
    }

    /* Tabs */

    .tabs {
        display: flex;
        align-items: center;
        gap: 5px;
        padding: 5px;
        background: #e9eef5;
        border-radius: 12px;
        margin-bottom: 18px;
        overflow-x: auto;
    }

    .tabs button {
        position: relative;
        border: 0;
        background: transparent;
        color: #64748b;
        cursor: pointer;
        padding: 10px 17px;
        border-radius: 9px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
        white-space: nowrap;
    }

    .tabs button:hover { color: #334155; }

    .tabs button.active {
        background: #ffffff;
        color: #111827;
        box-shadow: 0 2px 7px rgba(15, 23, 42, 0.08);
    }

    .tabs button span {
        margin-right: 5px;
        padding: 2px 6px;
        border-radius: 999px;
        background: #e2e8f0;
        font-size: 9px;
    }

    .tab-dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        margin-right: 6px;
        border-radius: 50%;
        background: #2563eb;
    }

    /* Content */

    .tab-content { animation: fadeIn 0.18s ease; }

    @keyframes fadeIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
    }

    .two-column {
        display: grid;
        grid-template-columns: minmax(0, 1.2fr) minmax(320px, 0.8fr);
        gap: 18px;
        margin-bottom: 18px;
    }

    .panel {
        background: #ffffff;
        border: 1px solid #e8edf4;
        border-radius: 18px;
        padding: 23px;
        margin-bottom: 18px;
        box-shadow: 0 8px 28px rgba(15, 23, 42, 0.035);
    }

    .panel:last-child { margin-bottom: 0; }

    .panel-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 20px;
        margin-bottom: 20px;
    }

    .panel-header h2 { margin: 0; font-size: 19px; font-weight: 900; color: #111827; }

    .panel-header p { margin: 6px 0 0; color: #64748b; font-size: 12px; line-height: 1.7; }

    /* Details */

    .details-list { display: flex; flex-direction: column; gap: 18px; }

    .detail-item { border-bottom: 1px solid #eef2f7; padding-bottom: 15px; }
    .detail-item:last-child { border-bottom: 0; padding-bottom: 0; }

    .detail-item > span {
        display: block;
        color: #94a3b8;
        font-size: 10px;
        font-weight: 800;
        margin-bottom: 6px;
    }

    .detail-item strong { display: block; color: #334155; font-size: 13px; }

    .detail-item p {
        margin: 0;
        color: #64748b;
        font-size: 12px;
        line-height: 1.8;
        overflow-wrap: anywhere;
    }

    .brief-link {
        display: block;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        text-align: left;
        margin-top: 6px;
        color: #1d4ed8;
        font-size: 12px;
        font-weight: 700;
        text-decoration: underline;
        text-underline-offset: 3px;
    }

    .detail-item p + .brief-link { margin-top: 8px; }

    .large-status {
        padding: 25px;
        border-radius: 14px;
        background: #f8fafc;
        text-align: center;
        margin-bottom: 15px;
    }

    .large-status .status-badge { font-size: 13px; padding: 8px 17px; }

    .permission-note {
        margin: 14px 0 0;
        padding: 10px 12px;
        border-radius: 9px;
        background: #f8fafc;
        color: #64748b;
        font-size: 11px;
        line-height: 1.7;
    }

    .date-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-top: 14px;
    }

    .date-grid > div { padding: 12px; background: #f8fafc; border-radius: 10px; }
    .date-grid span { display: block; color: #94a3b8; font-size: 9px; margin-bottom: 5px; }
    .date-grid strong { color: #334155; font-size: 11px; }

    /* People */

    .people-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }

    .person-card {
        display: flex;
        align-items: center;
        gap: 12px;
        border: 1px solid #e8edf4;
        border-radius: 13px;
        padding: 13px;
    }

    .person-avatar {
        width: 42px;
        height: 42px;
        flex-shrink: 0;
        border-radius: 11px;
        background: #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 19px;
    }

    .person-card span { display: block; color: #94a3b8; font-size: 10px; margin-bottom: 4px; }
    .person-card strong { display: block; color: #334155; font-size: 12px; }

    /* Checkpoints */

    .checkpoint-progress {
        text-align: center;
        padding: 8px 14px;
        border-radius: 10px;
        background: #f8fafc;
    }

    .checkpoint-progress strong { display: block; font-size: 16px; font-weight: 900; direction: ltr; }
    .checkpoint-progress span { color: #94a3b8; font-size: 9px; }

    .cp-list { display: flex; flex-direction: column; gap: 14px; }

    .cp-item {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr) minmax(210px, 0.9fr);
        gap: 14px;
        align-items: stretch;
        padding: 15px;
        border: 1px solid #e8edf4;
        border-radius: 14px;
        background: #ffffff;
    }

    .cp-item.state-approved { border-color: #86efac; background: #f6fef9; }
    .cp-item.state-revision { border-color: #fde68a; background: #fffdf5; }

    .cp-info { min-width: 0; display: flex; flex-direction: column; gap: 9px; }

    .cp-title-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }

    .cp-index {
        width: 27px;
        height: 27px;
        border-radius: 50%;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        background: #111827;
        color: #ffffff;
        font-size: 11px;
        font-weight: 900;
        flex-shrink: 0;
    }

    .cp-title-row h3 {
        margin: 0;
        font-size: 14px;
        font-weight: 900;
        color: #334155;
        overflow-wrap: anywhere;
    }

    .cp-state { padding: 4px 9px; border-radius: 999px; font-size: 9px; font-weight: 900; }
    .cp-state.waiting { background: #e2e8f0; color: #475569; }
    .cp-state.review { background: #dbeafe; color: #1d4ed8; }
    .cp-state.revision { background: #fef3c7; color: #92400e; }
    .cp-state.approved { background: #dcfce7; color: #166534; }

    .cp-info > p { margin: 0; color: #64748b; font-size: 11px; line-height: 1.7; }

    .cp-comment {
        padding: 10px 12px;
        border: 1px solid #fde68a;
        border-radius: 10px;
        background: #fffbeb;
    }

    .cp-comment.in-modal { margin-bottom: 16px; }

    .cp-comment span { display: block; margin-bottom: 4px; color: #92400e; font-size: 10px; font-weight: 900; }

    .cp-comment p {
        margin: 0;
        color: #78350f;
        font-size: 12px;
        line-height: 1.7;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }

    .cp-design {
        position: relative;
        min-height: 130px;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 10px;
        border: 1px dashed #cbd5e1;
        border-radius: 12px;
        background: #ffffff;
        overflow: hidden;
    }

    .cp-design.approved { border: 2px solid #22c55e; }

    .cp-approved-mark {
        position: absolute;
        top: 9px;
        left: 9px;
        z-index: 2;
        width: 32px;
        height: 32px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #16a34a;
        color: #ffffff;
        font-size: 18px;
        font-weight: 900;
        box-shadow: 0 4px 12px rgba(22, 163, 74, 0.4);
    }

    .cp-image-link { display: block; width: 100%; }

    .cp-image-link img {
        display: block;
        width: 100%;
        max-height: 220px;
        object-fit: contain;
        border-radius: 8px;
    }

    .cp-file-link {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 5px;
        max-width: 100%;
        padding: 10px;
        text-align: center;
        text-decoration: none;
        color: #334155;
    }

    .cp-file-link > span { font-size: 28px; }
    .cp-file-link strong { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
    .cp-file-link small { color: #1d4ed8; font-size: 11px; font-weight: 800; }

    .cp-design-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; color: #94a3b8; text-align: center; }
    .cp-design-empty span { font-size: 26px; opacity: 0.7; }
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

    .cp-actions {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 10px;
    }

    .edit-checkpoint {
        border: 0;
        background: #111827;
        color: #ffffff;
        border-radius: 9px;
        padding: 10px 14px;
        cursor: pointer;
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
        white-space: nowrap;
    }

    .edit-checkpoint:hover:not(:disabled) { background: #000000; }
    .edit-checkpoint:disabled { opacity: 0.45; cursor: not-allowed; }

    /* Empty / locked */

    .empty-inline {
        text-align: center;
        padding: 50px 20px;
        background: #fafbfd;
        border: 1px dashed #dbe3ed;
        border-radius: 13px;
    }

    .empty-inline > div {
        width: 55px;
        height: 55px;
        margin: 0 auto 12px;
        border-radius: 16px;
        background: #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 25px;
    }

    .empty-inline h3 { margin: 0; font-size: 15px; }
    .empty-inline p { margin: 6px 0 0; color: #64748b; font-size: 11px; }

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

    /* Forms */

    .form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 15px; }

    .form-group { display: flex; flex-direction: column; gap: 7px; }
    .form-group.full { grid-column: 1 / -1; }

    .form-group label { color: #475569; font-size: 11px; font-weight: 800; }

    .form-group input,
    .form-group select,
    .form-group textarea {
        width: 100%;
        border: 1px solid #dfe6ef;
        border-radius: 9px;
        padding: 11px 12px;
        outline: 0;
        background: #ffffff;
        color: #334155;
        font-size: 12px;
        font-family: inherit;
        transition: 0.2s;
    }

    .form-group input:focus,
    .form-group select:focus,
    .form-group textarea:focus {
        border-color: #94a3b8;
        box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.15);
    }

    .form-group input:disabled,
    .form-group select:disabled,
    .form-group textarea:disabled { background: #f8fafc; opacity: 0.7; cursor: not-allowed; }

    .form-group textarea { resize: vertical; line-height: 1.7; }

    .file-picker { display: flex; flex-direction: column; gap: 7px; }
    .file-picker input[type="file"] { padding: 9px; cursor: pointer; }

    .selected-file { color: #64748b; font-size: 10px; overflow-wrap: anywhere; }

    .upload-progress > div {
        display: flex;
        justify-content: space-between;
        margin-bottom: 6px;
        color: #475569;
        font-size: 10px;
    }

    .upload-progress progress { width: 100%; height: 7px; accent-color: #2563eb; }

    .form-actions { display: flex; justify-content: flex-start; margin-top: 18px; }

    .form-actions button {
        border: 0;
        background: #111827;
        color: #ffffff;
        border-radius: 9px;
        padding: 11px 18px;
        cursor: pointer;
        font-family: inherit;
        font-size: 12px;
        font-weight: 800;
    }

    .form-actions button:disabled { opacity: 0.6; cursor: not-allowed; }

    .current-file-block { margin-top: 22px; padding-top: 18px; border-top: 1px solid #eef2f7; }
    .current-file-block h4 { margin: 0 0 10px; font-size: 12px; color: #64748b; }

    .file-current { display: flex; flex-direction: column; gap: 9px; }

    .file-current-image {
        display: block;
        border: 1px solid #e2e8f0;
        border-radius: 11px;
        background: #ffffff;
        overflow: hidden;
    }

    .file-current-image img { display: block; width: 100%; max-height: 260px; object-fit: contain; }

    .file-current-link {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        min-height: 42px;
        padding: 0 14px;
        border-radius: 10px;
        background: #111827;
        color: #ffffff;
        text-decoration: none;
        font-size: 12px;
        font-weight: 800;
    }

    .file-current-link span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .file-current-link b { flex-shrink: 0; }

    .file-empty {
        padding: 20px 14px;
        border: 1px dashed #cbd5e1;
        border-radius: 11px;
        background: #f8fafc;
        color: #94a3b8;
        font-size: 11px;
        text-align: center;
    }

    .assignment-label {
        color: #475569;
        background: #f1f5f9;
        border-radius: 999px;
        padding: 6px 10px;
        font-size: 9px;
        font-weight: 900;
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

    /* Modal */

    .modal-overlay {
        position: fixed;
        inset: 0;
        z-index: 9999;
        background: rgba(15, 23, 42, 0.48);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
    }

    .modal {
        width: min(550px, 100%);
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

    .modal-header h2 { margin: 0; font-size: 19px; font-weight: 900; }
    .modal-header p { margin: 5px 0 0; color: #64748b; font-size: 11px; }

    .modal-header > button {
        width: 32px;
        height: 32px;
        border: 0;
        border-radius: 8px;
        background: #f1f5f9;
        cursor: pointer;
        font-size: 20px;
        color: #64748b;
    }

    .modal .form-group { margin-bottom: 14px; }

    .modal-actions { display: flex; justify-content: flex-start; gap: 8px; margin-top: 20px; }

    .cancel-button,
    .save-button {
        border: 0;
        border-radius: 9px;
        padding: 10px 17px;
        cursor: pointer;
        font-family: inherit;
        font-size: 11px;
        font-weight: 800;
    }

    .cancel-button { background: #f1f5f9; color: #475569; }
    .save-button { background: #111827; color: #ffffff; }

    .cancel-button:disabled,
    .save-button:disabled { opacity: 0.6; cursor: not-allowed; }

    /* Error page */

    .error-page {
        background: #ffffff;
        border: 1px solid #e8edf4;
        border-radius: 20px;
        padding: 70px 25px;
        text-align: center;
        margin-top: 20px;
    }

    .error-page-icon {
        width: 70px;
        height: 70px;
        margin: 0 auto 18px;
        border-radius: 20px;
        background: #f1f5f9;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 30px;
    }

    .error-page h2 { margin: 0; font-size: 22px; font-weight: 900; }

    .error-page p {
        color: #64748b;
        font-size: 13px;
        margin: 8px auto 20px;
        max-width: 500px;
        line-height: 1.8;
    }

    .error-page button {
        border: 0;
        background: #111827;
        color: #ffffff;
        border-radius: 9px;
        padding: 11px 18px;
        cursor: pointer;
        font-size: 12px;
        font-weight: 800;
    }

    /* Responsive */

    @media (max-width: 900px) {
        .project-header { flex-direction: column; align-items: stretch; }
        .assignment-card { min-width: 0; }
        .two-column { grid-template-columns: 1fr; }
        .people-grid { grid-template-columns: 1fr; }
        .cp-item { grid-template-columns: 1fr; }
        .cp-actions .edit-checkpoint { width: 100%; }
    }

    @media (max-width: 650px) {
        .project-container { width: calc(100% - 24px); padding-top: 92px; }
        .project-header { padding: 18px; }
        .project-header-main { align-items: flex-start; }
        .project-header h1 { font-size: 22px; }
        .header-meta { flex-direction: column; align-items: flex-start; gap: 7px; }
        .panel { padding: 17px; }
        .form-grid { grid-template-columns: 1fr; }
        .form-group.full { grid-column: auto; }
        .date-grid { grid-template-columns: 1fr; }
        .tabs button { padding: 9px 13px; }
    }

`;