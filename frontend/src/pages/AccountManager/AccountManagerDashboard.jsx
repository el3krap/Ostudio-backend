// frontend/src/pages/AccountManager/AccountManagerDashboard.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';

import { useLocation, useNavigate } from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    createProjectWithBrief,
    deleteMyProject,
    getAccountManagerDashboardData,
    getActiveCoordinators
} from '../../services/accountManagerService';
import { getCoordinatorName } from '../../utils/accountManagerHelpers';


/* =========================================================
   Constants
========================================================= */

// الحد الأقصى لحجم ملف البريف.
// لازم يطابق حد الـ backend (4MB بسبب حد Vercel على حجم الطلب).
// للملفات الأكبر استخدم الرفع المباشر لـ Cloudinary.
const MAX_BRIEF_SIZE = 4 * 1024 * 1024;
const MAX_BRIEF_SIZE_LABEL = '4MB';

// رسالة النجاح: تفضل ظاهرة ثانيتين ثم تختفي تدريجيًا على مدار ثانيتين
const SUCCESS_VISIBLE_MS = 2000;
const SUCCESS_FADE_MS = 2000;

const EMPTY_FORM = {
    projectName: '',
    brief: '',
    briefName: '',
    briefFile: null,
    description: '',
    startDate: '',
    deadline: '',
    managerNotes: '',
    coordinatorId: ''
};


/* =========================================================
   Helpers
========================================================= */

function getId(item) {
    if (!item) return '';

    return (
        item._id ||
        item.id ||
        item.mongoId ||
        ''
    );
}

function getProjectName(project) {
    return (
        project?.projectName ||
        project?.name ||
        project?.title ||
        'مشروع بدون اسم'
    );
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

// الوصف: بدون اسم ملف البريف. لو مفيش وصف بيرجع فاضي ومبيتعرضش.
function getProjectDescription(project) {
    const brief = project?.brief;

    return (
        project?.description ||
        project?.managerNotes ||
        (brief && !isUrl(brief) ? brief : '') ||
        ''
    );
}

// رابط البريف (بيرجع فاضي لو القيمة مش رابط حقيقي).
function getBriefUrl(project) {
    const value = String(
        project?.briefFileUrl ||
        project?.brief ||
        ''
    ).trim();

    return isUrl(value) ? value : '';
}

function isCompleted(status) {
    return ['completed', 'complete', 'done'].includes(status);
}

function isInProgress(status) {
    return ['in-progress', 'in_progress', 'progress'].includes(status);
}

function getStatusLabel(status) {
    if (isCompleted(status)) return 'مكتمل';
    if (isInProgress(status)) return 'جاري التجهيز';
    if (status === 'pending') return 'معلق';

    return status || 'غير محدد';
}

function getStatusClass(status) {
    if (isCompleted(status)) return 'status-completed';
    if (isInProgress(status)) return 'status-progress';
    if (status === 'pending') return 'status-pending';

    return 'status-default';
}

function formatDate(value) {
    if (!value) {
        return 'غير محدد';
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return String(value);
    }

    return date.toLocaleDateString('ar-EG', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function getCheckpointProgress(project) {
    const checkpoints = Array.isArray(project?.checkpoints)
        ? project.checkpoints
        : [];

    if (checkpoints.length === 0) return 0;

    const completed = checkpoints.filter(
        (checkpoint) =>
            Boolean(checkpoint?.isCompleted) ||
            checkpoint?.reviewStatus === 'approved'
    ).length;

    return Math.round((completed / checkpoints.length) * 100);
}

function hasDesigner(project) {
    return Boolean(
        project?.assignedDesigner ||
        project?.assignedDesignerId ||
        project?.assignedDesignerName
    );
}

function hasPresenter(project) {
    return Boolean(
        project?.assignedPresenter ||
        project?.assignedPresenterId ||
        project?.assignedPresenterName
    );
}

function isOverdue(project) {
    if (!project?.deadline || isCompleted(project?.status)) {
        return false;
    }

    const deadline = new Date(project.deadline);

    if (Number.isNaN(deadline.getTime())) return false;

    return deadline.getTime() < Date.now();
}


/* =========================================================
   Component
========================================================= */

export default function AccountManagerDashboard() {
    const navigate = useNavigate();
    const location = useLocation();

    // نقطة النزول لما المستخدم يضغط "كل المشاريع"
    const projectsSectionRef = useRef(null);

    const [user, setUser] = useState(null);
    const [projects, setProjects] = useState([]);
    const [coordinators, setCoordinators] = useState([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [successFading, setSuccessFading] = useState(false);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [assignmentFilter, setAssignmentFilter] = useState('all');
    const [deadlineFilter, setDeadlineFilter] = useState('all');
    const [sortBy, setSortBy] = useState('newest');

    const [showCreateModal, setShowCreateModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const [projectToDelete, setProjectToDelete] = useState(null);

    const [creating, setCreating] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const [form, setForm] = useState({ ...EMPTY_FORM });


    /* =====================================================
       Authentication
    ===================================================== */

    const verifyUser = useCallback(() => {
        const currentUser = getCurrentUser();

        if (!currentUser || currentUser.role !== 'account_manager') {
            navigate('/login', { replace: true });
            return null;
        }

        setUser(currentUser);

        return currentUser;
    }, [navigate]);


    /* =====================================================
       Load Dashboard + Projects + Coordinators
    ===================================================== */

    const loadData = useCallback(
        async (showLoader = true) => {
            try {
                if (showLoader) {
                    setLoading(true);
                } else {
                    setRefreshing(true);
                }

                setError('');

                const currentUser = verifyUser();

                if (!currentUser) {
                    return;
                }

                const [
                    projectsResult,
                    coordinatorsResult
                ] = await Promise.all([
                    getAccountManagerDashboardData(),
                    // فشل تحميل المنسقين ما يمنعش عرض المشاريع
                    getActiveCoordinators().catch((err) => {
                        console.warn('Load coordinators failed:', err);
                        return [];
                    })
                ]);

                setCoordinators(
                    Array.isArray(coordinatorsResult)
                        ? coordinatorsResult
                        : []
                );

                setProjects(
                    Array.isArray(projectsResult?.projects)
                        ? projectsResult.projects
                        : []
                );
            } catch (err) {
                console.error('Account Manager Dashboard Error:', err);

                if (err?.status === 401 || err?.status === 403) {
                    navigate('/login', { replace: true });
                    return;
                }

                setError(
                    err?.message ||
                    'حدث خطأ أثناء تحميل لوحة التحكم.'
                );
            } finally {
                if (showLoader) {
                    setLoading(false);
                } else {
                    setRefreshing(false);
                }
            }
        },
        [navigate, verifyUser]
    );


    useEffect(() => {
        loadData();
    }, [loadData]);


    /* =====================================================
       Scroll To Projects
       - زرار "كل المشاريع" بينزل لقسم المشاريع
       - كمان لو الرابط فيه #projects بينزل تلقائيًا بعد التحميل
    ===================================================== */

    const scrollToProjects = useCallback(() => {
        projectsSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    }, []);

    useEffect(() => {
        if (loading || location.hash !== '#projects') {
            return;
        }

        const timer = setTimeout(scrollToProjects, 100);

        return () => clearTimeout(timer);
    }, [loading, location.hash, scrollToProjects]);


    /* =====================================================
       Success Toast Timer
       - تظهر في نص الصفحة ثانيتين
       - بعدها تختفي تدريجيًا على مدار ثانيتين
       - العدّاد بيبدأ بعد ما التحميل يخلص
    ===================================================== */

    useEffect(() => {
        if (!success || loading) {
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
    }, [success, loading]);


    /* =====================================================
       Statistics
    ===================================================== */

    const statistics = useMemo(() => {
        const total = projects.length;

        const completed = projects.filter(
            (project) => isCompleted(project?.status)
        ).length;

        const inProgress = projects.filter(
            (project) => isInProgress(project?.status)
        ).length;

        const pending = projects.filter(
            (project) => project?.status === 'pending'
        ).length;

        const overdue = projects.filter(isOverdue).length;

        return {
            total,
            completed,
            inProgress,
            pending,
            overdue
        };
    }, [projects]);


    /* =====================================================
       Filter + Sort Projects
    ===================================================== */

    const hasActiveFilters =
        Boolean(search) ||
        statusFilter !== 'all' ||
        assignmentFilter !== 'all' ||
        deadlineFilter !== 'all';

    const clearFilters = () => {
        setSearch('');
        setStatusFilter('all');
        setAssignmentFilter('all');
        setDeadlineFilter('all');
    };

    const filteredProjects = useMemo(() => {
        let result = [...projects];

        const query = search.trim().toLowerCase();

        if (query) {
            result = result.filter((project) => {
                const searchable = [
                    project?.projectName,
                    project?.name,
                    project?.brief,
                    project?.briefName,
                    project?.description,
                    project?.managerNotes,
                    getCoordinatorName(project, coordinators),
                    project?.coordinatorNotes,
                    project?.assignedDesignerName,
                    project?.assignedPresenterName,
                    project?.assignedDesigner?.name,
                    project?.assignedPresenter?.name
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();

                return searchable.includes(query);
            });
        }

        if (statusFilter !== 'all') {
            result = result.filter((project) => {
                const status = project?.status;

                return (
                    (statusFilter === 'completed' && isCompleted(status)) ||
                    (statusFilter === 'in-progress' && isInProgress(status)) ||
                    (statusFilter === 'pending' && status === 'pending')
                );
            });
        }

        if (assignmentFilter !== 'all') {
            result = result.filter((project) => {
                const designer = hasDesigner(project);
                const presenter = hasPresenter(project);

                if (assignmentFilter === 'assigned') {
                    return designer || presenter;
                }

                if (assignmentFilter === 'fully-assigned') {
                    return designer && presenter;
                }

                if (assignmentFilter === 'unassigned') {
                    return !designer && !presenter;
                }

                return true;
            });
        }

        if (deadlineFilter !== 'all') {
            result = result.filter((project) => {
                const overdue = isOverdue(project);
                const hasDeadline = Boolean(project?.deadline);

                if (deadlineFilter === 'overdue') return overdue;

                if (deadlineFilter === 'with-deadline') {
                    return hasDeadline && !overdue;
                }

                if (deadlineFilter === 'no-deadline') {
                    return !hasDeadline;
                }

                return true;
            });
        }

        result.sort((a, b) => {
            if (sortBy === 'oldest') {
                return (
                    new Date(a?.createdAt || 0).getTime() -
                    new Date(b?.createdAt || 0).getTime()
                );
            }

            if (sortBy === 'deadline') {
                return (
                    new Date(a?.deadline || '9999-12-31').getTime() -
                    new Date(b?.deadline || '9999-12-31').getTime()
                );
            }

            if (sortBy === 'name') {
                return String(getProjectName(a)).localeCompare(
                    String(getProjectName(b)),
                    'ar'
                );
            }

            return (
                new Date(b?.createdAt || 0).getTime() -
                new Date(a?.createdAt || 0).getTime()
            );
        });

        return result;
    }, [
        projects,
        coordinators,
        search,
        statusFilter,
        assignmentFilter,
        deadlineFilter,
        sortBy
    ]);


    /* =====================================================
       Form
    ===================================================== */

    const updateForm = (field, value) => {
        setForm((previous) => ({
            ...previous,
            [field]: value
        }));
    };

    const resetForm = () => {
        setForm({ ...EMPTY_FORM });
    };

    const openCreateModal = () => {
        setError('');
        setSuccess('');
        resetForm();
        setShowCreateModal(true);
    };

    const closeCreateModal = () => {
        if (creating) return;

        setShowCreateModal(false);
        resetForm();
    };

    // اختيار ملف البريف: أي نوع ملف مسموح، مع حد أقصى للحجم فقط
    const handleBriefChange = (event) => {
        const file = event.target.files?.[0] || null;

        if (file && file.size > MAX_BRIEF_SIZE) {
            setError(
                `حجم الملف كبير جدًا، الحد الأقصى ${MAX_BRIEF_SIZE_LABEL}.`
            );

            event.target.value = '';
            updateForm('briefFile', null);

            return;
        }

        setError('');
        updateForm('briefFile', file);
    };


    /* =====================================================
       Create Project
    ===================================================== */

    const handleCreateProject = async (event) => {
        event.preventDefault();

        if (!form.projectName.trim()) {
            setError('اسم المشروع مطلوب.');
            return;
        }

        if (!form.coordinatorId) {
            setError('اختار الـ Coordinator المسؤول عن المشروع.');
            return;
        }

        try {
            setCreating(true);
            setError('');
            setSuccess('');

            // الملف بيترفع الأول وبعدين المشروع بيتعمل
            await createProjectWithBrief({
                projectName: form.projectName.trim(),
                briefFile: form.briefFile,
                description: form.description.trim(),
                startDate: form.startDate || null,
                deadline: form.deadline || null,
                managerNotes: form.managerNotes.trim(),
                assignedCoordinator: form.coordinatorId
            });

            resetForm();

            setShowCreateModal(false);

            setSuccess(
                'تم إنشاء المشروع بنجاح وتم إرسال إشعار للـ Coordinator.'
            );

            await loadData(false);
        } catch (err) {
            console.error('Create project error:', err);

            setError(
                err?.message ||
                'تعذر إنشاء المشروع.'
            );
        } finally {
            setCreating(false);
        }
    };


    /* =====================================================
       Delete Project
    ===================================================== */

    const openDeleteModal = (project) => {
        setProjectToDelete(project);
        setShowDeleteModal(true);
        setError('');
    };

    const closeDeleteModal = () => {
        if (deleting) return;

        setShowDeleteModal(false);
        setProjectToDelete(null);
    };

    const handleDeleteProject = async () => {
        if (!projectToDelete) return;

        const projectId = getId(projectToDelete);

        if (!projectId) {
            setError('معرف المشروع غير موجود.');
            return;
        }

        try {
            setDeleting(true);
            setError('');
            setSuccess('');

            await deleteMyProject(projectId);

            setProjects((previous) =>
                previous.filter(
                    (project) => getId(project) !== projectId
                )
            );

            setShowDeleteModal(false);
            setProjectToDelete(null);

            setSuccess('تم حذف المشروع بنجاح.');

            // تحديث أرقام الإحصائيات القادمة من الـ backend
            loadData(false);
        } catch (err) {
            console.error('Delete project error:', err);

            setError(err?.message || 'تعذر حذف المشروع.');
        } finally {
            setDeleting(false);
        }
    };


    /* =====================================================
       Navigation
    ===================================================== */

    const openProject = (projectId) => {
        if (!projectId) {
            return;
        }

        navigate(`/account-manager/projects/${projectId}`);
    };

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
            <Loading
                fullScreen
                message="Account Manager..."
            />
        );
    }


    /* =====================================================
       Render
    ===================================================== */

    return (
        <div className="account-manager-dashboard-page">

            <Navbar
                user={user}
                onLogout={handleLogout}
                title="OSTUDIO"
            />

            <main className="dashboard-container">

                {/* Header */}

                <section className="page-header">

                    <div className="header-actions">

                        <button
                            type="button"
                            className="refresh-button"
                            disabled={refreshing}
                            onClick={() => loadData(false)}
                        >
                            {refreshing ? 'جاري التحديث...' : 'تحديث'}
                        </button>

                        <button
                            type="button"
                            className="create-button"
                            onClick={openCreateModal}
                        >
                            + مشروع جديد
                        </button>

                    </div>

                </section>


                {/* Alerts */}

                {error && (
                    <div className="alert error-alert">
                        <span>⚠️</span>
                        <div>{error}</div>
                        <button type="button" onClick={() => setError('')}>
                            ×
                        </button>
                    </div>
                )}


                {/* Statistics */}

                <section className="stats-grid">

                    <div className="stat-card">
                        <div className="stat-icon">📁</div>
                        <div>
                            <span>إجمالي المشاريع</span>
                            <strong>
                                {statistics.total}
                            </strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">🔄</div>
                        <div>
                            <span>جاري التجهيز</span>
                            <strong>
                                {statistics.inProgress}
                            </strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">✅</div>
                        <div>
                            <span>مكتملة</span>
                            <strong>
                                {statistics.completed}
                            </strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">⏳</div>
                        <div>
                            <span>معلقة</span>
                            <strong>
                                {statistics.pending}
                            </strong>
                        </div>
                    </div>


                    <div className="stat-card">
                        <div className="stat-icon">⚠️</div>
                        <div>
                            <span>متأخرة</span>
                            <strong>
                                {statistics.overdue}
                            </strong>
                        </div>
                    </div>

                </section>


                {/* Quick Actions */}

                <section className="quick-actions">

                    <button
                        type="button"
                        onClick={() => {
                            clearFilters();
                            scrollToProjects();
                        }}
                    >
                        <span>📁</span>
                        <div>
                            <strong>كل المشاريع</strong>
                            <small></small>
                        </div>
                        <b>↓</b>
                    </button>

                    <button
                        type="button"
                        onClick={() => {
                            clearFilters();
                            setAssignmentFilter('assigned');
                            scrollToProjects();
                        }}
                    >
                        <span>🎨</span>
                        <div>
                            <strong>التعيينات</strong>
                            <small></small>
                        </div>
                        <b>↓</b>
                    </button>

                </section>


                {/* Projects Section */}

                <section
                    id="projects"
                    ref={projectsSectionRef}
                    className="projects-section"
                >

                    <div className="section-header">

                        <div>
                            <h2>كل المشاريع</h2>
                            <p></p>
                        </div>

                    </div>


                    {/* Filters */}

                    <div className="filters-card">

                        <div className="search-box">

                            <span>🔎</span>

                            <input
                                type="text"
                                placeholder="ابحث باسم المشروع أو الـ Brief أو المصمم..."
                                value={search}
                                onChange={(event) =>
                                    setSearch(event.target.value)
                                }
                            />

                            {search && (
                                <button
                                    type="button"
                                    onClick={() => setSearch('')}
                                >
                                    ×
                                </button>
                            )}

                        </div>

                        <div className="filter-row">

                            <select
                                value={statusFilter}
                                onChange={(event) =>
                                    setStatusFilter(event.target.value)
                                }
                            >
                                <option value="all">كل الحالات</option>
                                <option value="in-progress">جاري التجهيز</option>
                                <option value="pending">معلقة</option>
                                <option value="completed">مكتملة</option>
                            </select>

                            <select
                                value={assignmentFilter}
                                onChange={(event) =>
                                    setAssignmentFilter(event.target.value)
                                }
                            >
                                <option value="all">كل التعيينات</option>
                                <option value="assigned">به Assignment</option>
                                <option value="fully-assigned">
                                    Designer + Presentation
                                </option>
                                <option value="unassigned">بدون Assignment</option>
                            </select>

                            <select
                                value={deadlineFilter}
                                onChange={(event) =>
                                    setDeadlineFilter(event.target.value)
                                }
                            >
                                <option value="all">كل المواعيد</option>
                                <option value="with-deadline">بها Deadline</option>
                                <option value="overdue">متأخرة</option>
                                <option value="no-deadline">بدون Deadline</option>
                            </select>

                            <select
                                value={sortBy}
                                onChange={(event) =>
                                    setSortBy(event.target.value)
                                }
                            >
                                <option value="newest">الأحدث أولاً</option>
                                <option value="oldest">الأقدم أولاً</option>
                                <option value="deadline">أقرب Deadline</option>
                                <option value="name">الاسم</option>
                            </select>

                        </div>

                    </div>


                    {/* Results Header */}

                    <div className="results-header">

                        <div>
                            <strong>{filteredProjects.length}</strong>
                            <span>مشروع ظاهر</span>
                        </div>

                        {hasActiveFilters && (
                            <button type="button" onClick={clearFilters}>
                                مسح الفلاتر
                            </button>
                        )}

                    </div>


                    {/* Project Cards */}

                    {filteredProjects.length === 0 ? (
                        <div className="empty-state">

                            <div className="empty-icon">📁</div>

                            <h3>لا توجد مشاريع</h3>

                            <p>
                                {projects.length === 0
                                    ? 'لم يتم إنشاء أي مشروع حتى الآن.'
                                    : 'لا توجد مشاريع تطابق البحث أو الفلتر الحالي.'}
                            </p>

                            {projects.length === 0 ? (
                                <button
                                    type="button"
                                    onClick={openCreateModal}
                                >
                                    + إنشاء أول مشروع
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                >
                                    عرض كل المشاريع
                                </button>
                            )}

                        </div>
                    ) : (
                        <div className="projects-grid">

                            {filteredProjects.map((project) => {
                                const projectId = getId(project);
                                const progress = getCheckpointProgress(project);
                                const briefUrl = getBriefUrl(project);
                                const description = getProjectDescription(project);
                                const overdue = isOverdue(project);

                                return (
                                    <article
                                        key={projectId}
                                        className="project-card"
                                        onClick={() => openProject(projectId)}
                                    >

                                        {/* Status: مستطيل بعرض الكارت */}

                                        <div
                                            className={`status-badge ${getStatusClass(
                                                project?.status
                                            )}`}
                                        >
                                            {getStatusLabel(project?.status)}
                                        </div>

                                        <div className="title-row">

                                            <div className="project-icon">📁</div>

                                            <h3>{getProjectName(project)}</h3>

                                            <button
                                                type="button"
                                                className="card-delete-button"
                                                aria-label="حذف المشروع"
                                                title="حذف المشروع"
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    openDeleteModal(project);
                                                }}
                                            >
                                                🗑
                                            </button>

                                        </div>

                                        {description && (
                                            <p className="project-description">
                                                {description}
                                            </p>
                                        )}

                                        <div className="project-info">

                                            <div>
                                                <span>البداية</span>
                                                <strong>
                                                    {formatDate(project?.startDate)}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Deadline</span>
                                                <strong
                                                    className={
                                                        overdue
                                                            ? 'overdue-text'
                                                            : ''
                                                    }
                                                >
                                                    {formatDate(project?.deadline)}
                                                </strong>
                                            </div>

                                        </div>

                                        <div className="progress-section">

                                            <div className="progress-label">
                                                <span>Checkpoints</span>
                                                <strong>{progress}%</strong>
                                            </div>

                                            <div className="progress-track">
                                                <div
                                                    className="progress-fill"
                                                    style={{ width: `${progress}%` }}
                                                />
                                            </div>

                                        </div>

                                        {briefUrl && (
                                            <a
                                                className="brief-link"
                                                href={briefUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                onClick={(event) =>
                                                    event.stopPropagation()
                                                }
                                            >
                                                📎 {project?.briefName || 'فتح البريف'}
                                            </a>
                                        )}

                                        <div className="card-footer">
                                            <span>فتح التفاصيل</span>
                                            <b>←</b>
                                        </div>

                                    </article>
                                );
                            })}

                        </div>
                    )}

                </section>

            </main>


            {/* Success Toast: في نص الصفحة وبيختفي تدريجيًا */}

            {success && (
                <div
                    className={`success-toast ${
                        successFading ? 'fading' : ''
                    }`}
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


            {/* Create Project Modal */}

            {showCreateModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={closeCreateModal}
                >

                    <div
                        className="modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="modal-header">

                            <button
                                type="button"
                                disabled={creating}
                                onClick={closeCreateModal}
                            >
                                ×
                            </button>

                        </div>

                        <form onSubmit={handleCreateProject}>

                            <div className="form-group">
                                <label>
                                    <strong>اسم المشروع</strong>
                                </label>

                                <input
                                    type="text"
                                    value={form.projectName}
                                    onChange={(event) =>
                                        updateForm(
                                            'projectName',
                                            event.target.value
                                        )
                                    }
                                    placeholder="اكتب اسم المشروع"
                                    disabled={creating}
                                    required
                                />
                            </div>

                            <div className="form-group">
                                <label>
                                    <strong>Brief</strong>
                                </label>

                                {/* مفيش accept، يعني أي نوع ملف مقبول */}
                                <input
                                    type="file"
                                    onChange={handleBriefChange}
                                    disabled={creating}
                                />

                                <small className="field-hint">
                                    أي نوع ملف (صورة، PDF، Word، Excel، ZIP...) - الحد الأقصى {MAX_BRIEF_SIZE_LABEL}
                                </small>

                                {form.briefFile && (
                                    <small>
                                        الملف المختار: {form.briefFile.name}
                                    </small>
                                )}

                                {form.briefName && !form.briefFile && (
                                    <small>
                                        الملف الحالي: {form.briefName}
                                    </small>
                                )}
                            </div>

                            <div className="form-group">
                                <label>
                                    <strong>وصف المشروع</strong>
                                </label>

                                <textarea
                                    rows={4}
                                    value={form.description}
                                    onChange={(event) =>
                                        updateForm('description', event.target.value)
                                    }
                                    placeholder="اكتب وصف المشروع..."
                                    disabled={creating}
                                />
                            </div>

                            <div className="date-row">

                                <div className="form-group">
                                    <label>
                                        <strong>تاريخ البداية</strong>
                                    </label>

                                    <input
                                        type="date"
                                        value={form.startDate}
                                        onChange={(event) =>
                                            updateForm('startDate', event.target.value)
                                        }
                                        disabled={creating}
                                    />
                                </div>

                                <div className="form-group">
                                    <label>
                                        <strong>موعد التسليم</strong>
                                    </label>

                                    <input
                                        type="date"
                                        value={form.deadline}
                                        onChange={(event) =>
                                            updateForm('deadline', event.target.value)
                                        }
                                        disabled={creating}
                                    />
                                </div>

                            </div>

                            <div className="form-group">
                                <label>
                                    <strong>ملاحظات</strong>
                                </label>

                                <textarea
                                    rows={4}
                                    value={form.managerNotes}
                                    onChange={(event) =>
                                        updateForm(
                                            'managerNotes',
                                            event.target.value
                                        )
                                    }
                                    placeholder="أي ملاحظات خاصة بالمشروع"
                                    disabled={creating}
                                />
                            </div>

                            <div className="form-group">
                                <label>
                                    <strong>Coordinator</strong>
                                </label>

                                <select
                                    value={form.coordinatorId}
                                    onChange={(event) =>
                                        updateForm(
                                            'coordinatorId',
                                            event.target.value
                                        )
                                    }
                                    required
                                    disabled={
                                        creating ||
                                        coordinators.length === 0
                                    }
                                >
                                    <option value="">
                                        {coordinators.length === 0
                                            ? 'لا يوجد Coordinators متاحين'
                                            : 'اختر الـ Coordinator'}
                                    </option>

                                    {coordinators.map((coordinator) => (
                                        <option
                                            key={getId(coordinator)}
                                            value={getId(coordinator)}
                                        >
                                            {coordinator.name ||
                                                coordinator.email ||
                                                getId(coordinator)}
                                            {coordinator.email
                                                ? ` — ${coordinator.email}`
                                                : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div className="modal-actions">

                                <button
                                    type="submit"
                                    className="save-button"
                                    disabled={creating}
                                >
                                    {creating
                                        ? 'جاري الإنشاء...'
                                        : 'إنشاء المشروع'}
                                </button>

                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={creating}
                                    onClick={closeCreateModal}
                                >
                                    إلغاء
                                </button>

                            </div>

                        </form>

                    </div>

                </div>
            )}


            {/* Delete Modal */}

            {showDeleteModal && projectToDelete && (
                <div
                    className="modal-overlay"
                    onMouseDown={closeDeleteModal}
                >

                    <div
                        className="modal delete-modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="delete-icon">🗑</div>

                        <h2>حذف المشروع؟</h2>

                        <p>
                            سيتم حذف مشروع
                            <strong>
                                {' '}
                                {getProjectName(projectToDelete)}
                                {' '}
                            </strong>
                            نهائيًا.
                            <br />
                            هذا الإجراء لا يمكن التراجع عنه.
                        </p>

                        <div className="modal-actions center">

                            <button
                                type="button"
                                className="cancel-button"
                                disabled={deleting}
                                onClick={closeDeleteModal}
                            >
                                إلغاء
                            </button>

                            <button
                                type="button"
                                className="danger-button"
                                disabled={deleting}
                                onClick={handleDeleteProject}
                            >
                                {deleting
                                    ? 'جاري الحذف...'
                                    : 'نعم، حذف المشروع'}
                            </button>

                        </div>

                    </div>

                </div>
            )}


            <style>{`

                .date-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 13px; }

                * {
                    box-sizing: border-box;
                }

                .account-manager-dashboard-page {
                    min-height: 100vh;
                    background: #f5f7fb;
                    color: #172033;
                    direction: rtl;
                }

                .dashboard-container {
                    width: min(1440px, calc(100% - 48px));
                    margin: 0 auto;
                    padding: 110px 0 60px;
                }

                /* Header */

                .page-header {
                    display: flex;
                    flex-direction: column;
                    align-items: stretch;
                    gap: 18px;
                    margin-bottom: 25px;
                }

                .header-actions {
                    display: flex;
                    align-items: center;
                    justify-content: flex-start;
                    align-self: flex-start;
                    gap: 9px;
                    direction: ltr;
                }

                .refresh-button,
                .create-button {
                    border-radius: 10px;
                    padding: 10px 15px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 900;
                }

                .refresh-button {
                    border: 1px solid #e2e8f0;
                    background: #ffffff;
                    color: #334155;
                }

                .create-button {
                    border: 1px solid #111827;
                    background: #111827;
                    color: #ffffff;
                }

                .refresh-button:hover {
                    background: #f8fafc;
                }

                .create-button:hover {
                    background: #1f2937;
                }

                .refresh-button:disabled {
                    opacity: 0.55;
                    cursor: not-allowed;
                }

                /* Alerts */

                .alert {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    padding: 13px 15px;
                    border-radius: 12px;
                    margin-bottom: 16px;
                    font-size: 12px;
                }

                .alert > div {
                    flex: 1;
                }

                .alert button {
                    border: 0;
                    background: transparent;
                    cursor: pointer;
                    font-size: 19px;
                }

                .error-alert {
                    background: #fff1f2;
                    border: 1px solid #fecdd3;
                    color: #9f1239;
                }

                /* Success Toast (center of the page, fades out) */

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
                    padding: 13px 15px;
                    border-radius: 12px;
                    background: #f0fdf4;
                    border: 1px solid #bbf7d0;
                    color: #166534;
                    font-size: 12px;
                    box-shadow: 0 18px 50px rgba(15, 23, 42, 0.18);
                    opacity: 1;
                    transition: opacity ${SUCCESS_FADE_MS}ms ease;
                }

                .success-toast > div {
                    flex: 1;
                }

                .success-toast button {
                    border: 0;
                    background: transparent;
                    color: inherit;
                    cursor: pointer;
                    font-size: 19px;
                }

                .success-toast.fading {
                    opacity: 0;
                    pointer-events: none;
                }

                /* Stats (5 cards on the same row, full width) */

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(5, minmax(0, 1fr));
                    gap: 13px;
                    width: 100%;
                    margin-bottom: 20px;
                }

                .stat-card {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    min-width: 0;
                    background: #ffffff;
                    border: 1px solid #e8edf4;
                    border-radius: 15px;
                    padding: 16px;
                    box-shadow: 0 6px 22px rgba(15, 23, 42, 0.035);
                }

                .stat-icon {
                    width: 42px;
                    height: 42px;
                    flex-shrink: 0;
                    border-radius: 12px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 18px;
                }

                .stat-card span {
                    display: block;
                    color: #64748b;
                    font-size: 9px;
                    margin-bottom: 5px;
                    white-space: nowrap;
                }

                .stat-card strong {
                    display: block;
                    color: #111827;
                    font-size: 21px;
                    font-weight: 900;
                }

                /* Quick Actions */

                .quick-actions {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 13px;
                    margin-bottom: 25px;
                }

                .quick-actions button {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    width: 100%;
                    border: 1px solid #e8edf4;
                    background: #ffffff;
                    border-radius: 15px;
                    padding: 15px;
                    cursor: pointer;
                    text-align: right;
                    font-family: inherit;
                    transition: transform 0.2s ease, box-shadow 0.2s ease;
                }

                .quick-actions button:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 12px 28px rgba(15, 23, 42, 0.07);
                }

                .quick-actions button > span {
                    width: 43px;
                    height: 43px;
                    flex-shrink: 0;
                    border-radius: 12px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 19px;
                }

                .quick-actions button div {
                    flex: 1;
                }

                .quick-actions strong {
                    display: block;
                    color: #1e293b;
                    font-size: 12px;
                    margin-bottom: 4px;
                }

                .quick-actions small {
                    color: #94a3b8;
                    font-size: 9px;
                }

                .quick-actions b {
                    color: #94a3b8;
                    font-size: 17px;
                }

                /* Projects Section */

                .projects-section {
                    /* مسافة عشان الـ Navbar الثابت ميغطيش العنوان عند النزول */
                    scroll-margin-top: 90px;
                    background: #ffffff;
                    border: 1px solid #e8edf4;
                    border-radius: 18px;
                    padding: 20px;
                }

                .section-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 15px;
                    margin-bottom: 15px;
                }

                .section-header h2 {
                    margin: 0;
                    color: #111827;
                    font-size: 18px;
                    font-weight: 900;
                }

                .section-header p {
                    margin: 5px 0 0;
                    color: #94a3b8;
                    font-size: 10px;
                }

                /* Filters */

                .filters-card {
                    margin-bottom: 15px;
                }

                .search-box {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    height: 41px;
                    border: 1px solid #e2e8f0;
                    border-radius: 9px;
                    padding: 0 11px;
                    margin-bottom: 10px;
                }

                .search-box input {
                    flex: 1;
                    min-width: 0;
                    border: 0;
                    outline: 0;
                    background: transparent;
                    color: #334155;
                    font-family: inherit;
                    font-size: 11px;
                }

                .search-box button {
                    border: 0;
                    background: transparent;
                    color: #94a3b8;
                    cursor: pointer;
                    font-size: 17px;
                }

                .filter-row {
                    display: grid;
                    grid-template-columns: repeat(4, minmax(0, 1fr));
                    gap: 8px;
                }

                .filter-row select {
                    width: 100%;
                    height: 41px;
                    border: 1px solid #e2e8f0;
                    border-radius: 9px;
                    background: #ffffff;
                    color: #475569;
                    padding: 0 10px;
                    outline: 0;
                    font-family: inherit;
                    font-size: 10px;
                }

                /* Results */

                .results-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 12px;
                }

                .results-header > div {
                    display: flex;
                    align-items: baseline;
                    gap: 5px;
                }

                .results-header strong {
                    color: #334155;
                    font-size: 16px;
                }

                .results-header span {
                    color: #64748b;
                    font-size: 11px;
                }

                .results-header button {
                    border: 0;
                    background: transparent;
                    color: #64748b;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 800;
                }

                /* Projects */

                .projects-grid {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 13px;
                }

                .project-card {
                    border: 1px solid #e8edf4;
                    border-radius: 15px;
                    padding: 16px;
                    cursor: pointer;
                    transition: transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease;
                }

                .project-card:hover {
                    transform: translateY(-3px);
                    border-color: #cbd5e1;
                    box-shadow: 0 14px 30px rgba(15, 23, 42, 0.07);
                }

                .title-row {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    margin-bottom: 10px;
                }

                .project-icon {
                    width: 40px;
                    height: 40px;
                    flex-shrink: 0;
                    border-radius: 11px;
                    background: #f8fafc;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 19px;
                }

                /* Status: full-width rectangle */

                .status-badge {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                    margin-bottom: 14px;
                    padding: 9px 12px;
                    border-radius: 9px;
                    font-size: 12px;
                    font-weight: 900;
                    text-align: center;
                }

                .status-completed {
                    background: #dcfce7;
                    color: #166534;
                }

                .status-progress {
                    background: #dbeafe;
                    color: #1d4ed8;
                }

                .status-pending {
                    background: #fef3c7;
                    color: #92400e;
                }

                .status-default {
                    background: #f1f5f9;
                    color: #475569;
                }

                .project-card h3 {
                    flex: 1;
                    min-width: 0;
                    margin: 0;
                    color: #111827;
                    font-size: 15px;
                    font-weight: 900;
                }

                .card-delete-button {
                    width: 26px;
                    height: 26px;
                    flex-shrink: 0;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    border: 1px solid #fecdd3;
                    border-radius: 7px;
                    background: #fff1f2;
                    color: #be123c;
                    cursor: pointer;
                    font-size: 12px;
                    transition: background 0.2s ease;
                }

                .card-delete-button:hover {
                    background: #ffe4e6;
                }

                .project-description {
                    height: 38px;
                    margin: 0 0 13px;
                    color: #64748b;
                    font-size: 10px;
                    line-height: 1.8;
                    display: -webkit-box;
                    -webkit-box-orient: vertical;
                    -webkit-line-clamp: 2;
                    overflow: hidden;
                }

                .project-info {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 8px;
                    border-top: 1px solid #eef2f7;
                    padding-top: 12px;
                }

                .project-info span {
                    display: block;
                    color: #94a3b8;
                    font-size: 8px;
                    margin-bottom: 4px;
                }

                .project-info strong {
                    display: block;
                    color: #475569;
                    font-size: 9px;
                }

                .overdue-text {
                    color: #be123c !important;
                }

                .progress-section {
                    margin-top: 13px;
                }

                .progress-label {
                    display: flex;
                    justify-content: space-between;
                    margin-bottom: 5px;
                }

                .progress-label span {
                    color: #94a3b8;
                    font-size: 8px;
                }

                .progress-label strong {
                    color: #475569;
                    font-size: 8px;
                }

                .progress-track {
                    height: 5px;
                    overflow: hidden;
                    border-radius: 999px;
                    background: #e2e8f0;
                }

                .progress-fill {
                    height: 100%;
                    border-radius: inherit;
                    background: #334155;
                    transition: width 0.25s ease;
                }

                .brief-link {
                    display: inline-block;
                    max-width: 100%;
                    margin-top: 12px;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    color: #1d4ed8;
                    font-size: 10px;
                    font-weight: 800;
                    text-decoration: none;
                }

                .brief-link:hover {
                    text-decoration: underline;
                }

                .card-footer {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    border-top: 1px solid #eef2f7;
                    padding-top: 12px;
                    margin-top: 13px;
                    color: #475569;
                    font-size: 13px;
                    font-weight: 900;
                }

                .card-footer b {
                    font-size: 22px;
                    font-weight: 900;
                    line-height: 1;
                }

                /* Empty */

                .empty-state {
                    text-align: center;
                    border: 1px dashed #dbe3ed;
                    border-radius: 15px;
                    padding: 55px 20px;
                }

                .empty-icon {
                    width: 60px;
                    height: 60px;
                    margin: 0 auto 13px;
                    border-radius: 18px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 27px;
                }

                .empty-state h3 {
                    margin: 0;
                    color: #111827;
                    font-size: 18px;
                    font-weight: 900;
                }

                .empty-state p {
                    margin: 7px 0 15px;
                    color: #94a3b8;
                    font-size: 11px;
                }

                .empty-state button {
                    border: 0;
                    border-radius: 8px;
                    background: #111827;
                    color: #ffffff;
                    padding: 9px 14px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 800;
                }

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
                    width: min(650px, 100%);
                    max-height: calc(100vh - 40px);
                    overflow-y: auto;
                    background: #ffffff;
                    border-radius: 18px;
                    padding: 22px;
                    box-shadow: 0 25px 70px rgba(15, 23, 42, 0.25);
                }

                .delete-modal {
                    width: min(440px, 100%);
                    text-align: center;
                }

                .modal-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 15px;
                    margin-bottom: 20px;
                }

                .modal-header > button {
                    width: 32px;
                    height: 32px;
                    border: 0;
                    border-radius: 8px;
                    background: #f1f5f9;
                    color: #64748b;
                    cursor: pointer;
                    font-size: 20px;
                }

                .form-group {
                    display: flex;
                    flex-direction: column;
                    gap: 7px;
                    margin-bottom: 14px;
                }

                .form-group label {
                    color: #475569;
                    font-size: 10px;
                    font-weight: 900;
                }

                .form-group label strong {
                    font-weight: 900;
                }

                .form-group small {
                    color: #64748b;
                    font-size: 10px;
                    word-break: break-all;
                }

                .form-group .field-hint {
                    color: #94a3b8;
                }

                .form-group input,
                .form-group textarea,
                .form-group select {
                    width: 100%;
                    border: 1px solid #dfe6ef;
                    border-radius: 9px;
                    padding: 11px 12px;
                    outline: 0;
                    background: #ffffff;
                    color: #334155;
                    font-family: inherit;
                    font-size: 11px;
                }

                .form-group input:focus,
                .form-group textarea:focus,
                .form-group select:focus {
                    border-color: #94a3b8;
                    box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.15);
                }

                .form-group input:disabled,
                .form-group textarea:disabled,
                .form-group select:disabled {
                    background: #f8fafc;
                    cursor: not-allowed;
                }

                .form-group textarea {
                    resize: vertical;
                    line-height: 1.7;
                }

                .modal-actions {
                    display: flex;
                    flex-direction: row;
                    direction: rtl;
                    justify-content: space-between;
                    align-items: center;
                    gap: 8px;
                    margin-top: 20px;
                }

                .modal-actions.center {
                    justify-content: center;
                }

                .cancel-button,
                .save-button,
                .danger-button {
                    border: 0;
                    border-radius: 9px;
                    padding: 10px 17px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 900;
                }

                .cancel-button {
                    background: #f1f5f9;
                    color: #475569;
                }

                .save-button {
                    background: #111827;
                    color: #ffffff;
                }

                .danger-button {
                    background: #be123c;
                    color: #ffffff;
                }

                .cancel-button:disabled,
                .save-button:disabled,
                .danger-button:disabled {
                    opacity: 0.55;
                    cursor: not-allowed;
                }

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

                .delete-modal h2 {
                    margin: 0;
                    color: #111827;
                    font-size: 19px;
                }

                .delete-modal p {
                    margin: 9px 0 0;
                    color: #64748b;
                    font-size: 12px;
                    line-height: 1.8;
                }

                /* Responsive */

                @media (max-width: 1200px) {
                    .stats-grid {
                        gap: 10px;
                    }

                    .stat-card {
                        gap: 10px;
                        padding: 14px 12px;
                    }

                    .projects-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 850px) {
                    .dashboard-container {
                        width: calc(100% - 24px);
                        padding-top: 95px;
                    }

                    .page-header {
                        flex-direction: column;
                    }

                    .header-actions {
                        width: 100%;
                        justify-content: flex-start;
                        flex-wrap: wrap;
                    }

                    .stats-grid {
                        gap: 8px;
                    }

                    .stat-card {
                        gap: 8px;
                        padding: 12px 9px;
                    }

                    .stat-icon {
                        width: 34px;
                        height: 34px;
                        font-size: 15px;
                    }

                    .stat-card strong {
                        font-size: 18px;
                    }

                    .quick-actions {
                        grid-template-columns: 1fr;
                    }

                    .filter-row {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 600px) {
                    .stats-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }

                    .stat-card:last-child:nth-child(odd) {
                        grid-column: 1 / -1;
                    }

                    .projects-grid,
                    .filter-row {
                        grid-template-columns: 1fr;
                    }

                    .modal {
                        padding: 17px;
                    }
                }

                @media (max-width: 400px) {
                    .stats-grid {
                        grid-template-columns: 1fr;
                    }
                }

            `}</style>

        </div>
    );
}