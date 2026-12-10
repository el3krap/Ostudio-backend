// frontend/src/pages/Coordinator/CoordinatorDashboard.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
    useState
} from 'react';

import { useNavigate } from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    getProjects,
    getCoordinatorSummary,
    getAvailableCoordinators,
    createProject,
    uploadProjectBrief
} from '../../services/coordinatorService';

/* =========================================================
   Constants
========================================================= */

// الحد الأقصى لحجم ملف البريف (لازم يطابق حد الـ backend).
const MAX_BRIEF_SIZE = 4 * 1024 * 1024;
const MAX_BRIEF_SIZE_LABEL = '4MB';

const EMPTY_FORM = {
    projectName: '',
    assignedCoordinator: '',
    description: '',
    managerNotes: '',
    startDate: '',
    deadline: ''
};

/* =========================================================
   Helpers
========================================================= */

function getId(item) {
    if (!item) return null;

    return (
        item._id ||
        item.mongoId ||
        item.id ||
        null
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

function getDesignerName(project) {
    if (
        project?.assignedDesigner &&
        typeof project.assignedDesigner === 'object'
    ) {
        return (
            project.assignedDesigner.name ||
            project.assignedDesigner.displayName ||
            project.assignedDesigner.email ||
            'مصمم'
        );
    }

    return project?.assignedDesignerName || null;
}

function getPresenterName(project) {
    if (
        project?.assignedPresenter &&
        typeof project.assignedPresenter === 'object'
    ) {
        return (
            project.assignedPresenter.name ||
            project.assignedPresenter.displayName ||
            project.assignedPresenter.email ||
            'مصمم عرض'
        );
    }

    return project?.assignedPresenterName || null;
}

function normalizeStatus(status) {
    if (
        ['completed', 'complete', 'done'].includes(status)
    ) {
        return 'completed';
    }

    return 'in-progress';
}

function getStatusLabel(status) {
    return normalizeStatus(status) === 'completed'
        ? 'مكتمل'
        : 'جاري التجهيز';
}

function formatDate(date) {
    if (!date) return 'غير محدد';

    try {
        const parsedDate = new Date(date);

        if (Number.isNaN(parsedDate.getTime())) {
            return 'غير محدد';
        }

        return parsedDate.toLocaleDateString('ar-EG', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    } catch {
        return 'غير محدد';
    }
}

/* =========================================================
   Component
========================================================= */

export default function CoordinatorDashboard() {
    const navigate = useNavigate();

    /* User */

    const [user, setUser] = useState(null);

    /* Projects */

    const [projects, setProjects] = useState([]);

    const [summary, setSummary] = useState({
        total: 0,
        completed: 0,
        inProgress: 0,
        assigned: 0,
        presentationAssigned: 0
    });

    /* Loading */

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    /* Errors */

    const [error, setError] = useState('');

    /* Filters */

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [assignmentFilter, setAssignmentFilter] = useState('all');

    /* Create Project Modal */

    const [showCreateModal, setShowCreateModal] = useState(false);

    const [creatingProject, setCreatingProject] = useState(false);

    const [formData, setFormData] = useState(EMPTY_FORM);

    const [briefFile, setBriefFile] = useState(null);

    /* Coordinators */

    const [coordinators, setCoordinators] = useState([]);

    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);

    /* =====================================================
       Load User
    ===================================================== */

    const loadUser = useCallback(async () => {
        const currentUser = await getCurrentUser();

        if (!currentUser || currentUser.role !== 'coordinator') {
            navigate('/login', { replace: true });
            return null;
        }

        setUser(currentUser);

        return currentUser;
    }, [navigate]);

    /* =====================================================
       Load Dashboard
    ===================================================== */

    const loadDashboard = useCallback(async (showRefresh = false) => {
        try {
            if (showRefresh) {
                setRefreshing(true);
            } else {
                setLoading(true);
            }

            setError('');

            const [
                projectsResult,
                summaryResult
            ] = await Promise.all([
                getProjects(),
                getCoordinatorSummary()
            ]);

            setProjects(
                Array.isArray(projectsResult)
                    ? projectsResult
                    : []
            );

            setSummary({
                total: Number(summaryResult?.total) || 0,
                completed: Number(summaryResult?.completed) || 0,
                inProgress: Number(summaryResult?.inProgress) || 0,
                assigned: Number(summaryResult?.assigned) || 0,
                presentationAssigned:
                    Number(summaryResult?.presentationAssigned) || 0
            });

        } catch (err) {
            setError(
                err?.message ||
                'حدث خطأ أثناء تحميل بيانات الـ Coordinator.'
            );
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    /* =====================================================
       Initial Load
    ===================================================== */

    useEffect(() => {
        let mounted = true;

        async function initialize() {
            try {
                const currentUser = await loadUser();

                if (!mounted || !currentUser) return;

                await loadDashboard();

            } catch (err) {
                if (mounted) {
                    setError(
                        err?.message ||
                        'حدث خطأ أثناء تحميل الصفحة.'
                    );

                    setLoading(false);
                }
            }
        }

        initialize();

        return () => {
            mounted = false;
        };
    }, [loadUser, loadDashboard]);

    /* =====================================================
       Reset Form
    ===================================================== */

    const resetForm = () => {
        setFormData({ ...EMPTY_FORM });
        setBriefFile(null);
    };

    /* =====================================================
       Open Create Modal
    ===================================================== */

    const openCreateModal = async () => {
        setError('');

        resetForm();

        setShowCreateModal(true);

        setCoordinatorsLoading(true);

        try {
            const result = await getAvailableCoordinators();

            setCoordinators(
                Array.isArray(result) ? result : []
            );

        } catch (err) {
            setCoordinators([]);

            setError(
                err?.message ||
                'تعذر تحميل قائمة المسؤولين.'
            );

        } finally {
            setCoordinatorsLoading(false);
        }
    };

    /* =====================================================
       Close Create Modal
    ===================================================== */

    const closeCreateModal = () => {
        if (creatingProject) return;

        resetForm();

        setShowCreateModal(false);
    };

    /* =====================================================
       Form Input Change
    ===================================================== */

    const handleInputChange = (event) => {
        const { name, value } = event.target;

        setFormData(current => ({
            ...current,
            [name]: value
        }));
    };

    /* =====================================================
       Handle Brief File
       أي نوع ملف مسموح، مع حد أقصى للحجم فقط
    ===================================================== */

    const handleBriefFileChange = (event) => {
        const file = event.target.files?.[0] || null;

        if (file && file.size > MAX_BRIEF_SIZE) {
            setError(
                `حجم الملف كبير جدًا، الحد الأقصى ${MAX_BRIEF_SIZE_LABEL}.`
            );

            event.target.value = '';
            setBriefFile(null);

            return;
        }

        setError('');
        setBriefFile(file);
    };

    /* =====================================================
       Create Project
    ===================================================== */

    const handleCreateProject = async (event) => {
        event.preventDefault();

        if (
            !formData.projectName.trim() ||
            !formData.assignedCoordinator
        ) {
            setError(
                'اكتب اسم المشروع واختر الـ Coordinator المسؤول عنه.'
            );

            return;
        }

        if (coordinators.length === 0) {
            setError(
                'لا توجد حسابات Coordinator متاحة للإسناد.'
            );

            return;
        }

        try {
            setCreatingProject(true);

            setError('');

            let briefUpload = {
                url: '',
                fileName: ''
            };

            if (briefFile) {
                briefUpload = await uploadProjectBrief(briefFile);
            }

            await createProject({
                ...formData,
                projectName: formData.projectName.trim(),
                brief: briefUpload.url,
                briefName: briefUpload.fileName
            });

            resetForm();

            setShowCreateModal(false);

            await loadDashboard(true);

        } catch (err) {
            setError(
                err?.message ||
                'حدث خطأ أثناء إنشاء المشروع.'
            );

        } finally {
            setCreatingProject(false);
        }
    };

    /* =====================================================
       Filter Projects
    ===================================================== */

    const filteredProjects = useMemo(() => {
        const normalizedSearch = search.trim().toLowerCase();

        return projects.filter(project => {
            const name = getProjectName(project).toLowerCase();

            const description =
                getProjectDescription(project).toLowerCase();

            const projectId = String(getId(project) || '').toLowerCase();

            const designer =
                String(getDesignerName(project) || '').toLowerCase();

            const presenter =
                String(getPresenterName(project) || '').toLowerCase();

            const matchesSearch =
                !normalizedSearch ||
                name.includes(normalizedSearch) ||
                description.includes(normalizedSearch) ||
                projectId.includes(normalizedSearch) ||
                designer.includes(normalizedSearch) ||
                presenter.includes(normalizedSearch);

            const projectStatus = normalizeStatus(project.status);

            const matchesStatus =
                statusFilter === 'all' ||
                projectStatus === statusFilter;

            const hasDesigner = Boolean(
                project.assignedDesigner ||
                project.assignedDesignerId
            );

            const hasPresenter = Boolean(
                project.assignedPresenter ||
                project.assignedPresenterId
            );

            let matchesAssignment = true;

            if (assignmentFilter === 'designer') {
                matchesAssignment = hasDesigner;
            }

            if (assignmentFilter === 'presentation') {
                matchesAssignment = hasPresenter;
            }

            if (assignmentFilter === 'unassigned') {
                matchesAssignment = !hasDesigner;
            }

            return (
                matchesSearch &&
                matchesStatus &&
                matchesAssignment
            );
        });
    }, [
        projects,
        search,
        statusFilter,
        assignmentFilter
    ]);

    /* =====================================================
       Statistics
    ===================================================== */

    const calculatedStats = useMemo(() => {
        const total = projects.length;

        const completed = projects.filter(
            project => normalizeStatus(project.status) === 'completed'
        ).length;

        const inProgress = total - completed;

        const assigned = projects.filter(
            project =>
                project.assignedDesigner ||
                project.assignedDesignerId
        ).length;

        const presentationAssigned = projects.filter(
            project =>
                project.assignedPresenter ||
                project.assignedPresenterId
        ).length;

        return {
            total,
            completed,
            inProgress,
            assigned,
            presentationAssigned
        };
    }, [projects]);

    const stats = projects.length > 0
        ? calculatedStats
        : summary;

    /* =====================================================
       Navigation
    ===================================================== */

    const openProject = (projectId) => {
        if (!projectId) return;

        navigate(`/coordinator/projects/${projectId}`);
    };

    const openAssignments = (projectId) => {
        if (!projectId) return;

        navigate(`/coordinator/projects/${projectId}/assignments`);
    };

    /* =====================================================
       Logout
    ===================================================== */

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch {
            // Ignore logout errors.
        }

        navigate('/login', { replace: true });
    };

    /* =====================================================
       Clear Filters
    ===================================================== */

    const clearFilters = () => {
        setSearch('');
        setStatusFilter('all');
        setAssignmentFilter('all');
    };

    const hasFilters =
        Boolean(search.trim()) ||
        statusFilter !== 'all' ||
        assignmentFilter !== 'all';

    /* =====================================================
       Loading
    ===================================================== */

    if (loading) {
        return (
            <Loading
                fullScreen
                message="Coordinator..."
            />
        );
    }

    /* =====================================================
       Render
    ===================================================== */

    return (
        <div className="coordinator-dashboard">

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
                            onClick={() => loadDashboard(true)}
                            disabled={refreshing}
                        >
                            {refreshing
                                ? '⟳ جاري التحديث'
                                : 'تحديث'}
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
                            <strong>{stats.total}</strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">🔄</div>
                        <div>
                            <span>جاري التجهيز</span>
                            <strong>{stats.inProgress}</strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">✅</div>
                        <div>
                            <span>مشاريع مكتملة</span>
                            <strong>{stats.completed}</strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">🎨</div>
                        <div>
                            <span>مشاريع لها مصمم</span>
                            <strong>{stats.assigned}</strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">🖥️</div>
                        <div>
                            <span>لها مصمم عرض</span>
                            <strong>{stats.presentationAssigned}</strong>
                        </div>
                    </div>

                </section>


                {/* Projects Section */}

                <section className="projects-section">

                    <div className="section-header">

                        <div>
                            <h2>جميع المشاريع</h2>
                            <p>
                                يمكنك متابعة المشروع وفتح تفاصيله وإدارة التعيينات.
                            </p>
                        </div>

                        <span className="projects-count">
                            {filteredProjects.length} مشروع
                        </span>

                    </div>


                    {/* Filters */}

                    <div className="filters-panel">

                        <div className="search-box">

                            <span>🔎</span>

                            <input
                                type="text"
                                placeholder="ابحث باسم المشروع أو المصمم..."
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

                        <select
                            value={statusFilter}
                            onChange={(event) =>
                                setStatusFilter(event.target.value)
                            }
                        >
                            <option value="all">كل الحالات</option>
                            <option value="in-progress">جاري التجهيز</option>
                            <option value="completed">مكتمل</option>
                        </select>

                        <select
                            value={assignmentFilter}
                            onChange={(event) =>
                                setAssignmentFilter(event.target.value)
                            }
                        >
                            <option value="all">كل التعيينات</option>
                            <option value="designer">له مصمم</option>
                            <option value="presentation">له مصمم عرض</option>
                            <option value="unassigned">بدون مصمم</option>
                        </select>

                        {hasFilters && (
                            <button
                                type="button"
                                className="clear-filter-button"
                                onClick={clearFilters}
                            >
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
                                {hasFilters
                                    ? 'لا توجد مشاريع مطابقة للفلاتر الحالية.'
                                    : 'لا توجد مشاريع متاحة حاليًا.'}
                            </p>

                            {hasFilters && (
                                <button
                                    type="button"
                                    onClick={clearFilters}
                                >
                                    مسح الفلاتر
                                </button>
                            )}

                        </div>
                    ) : (
                        <div className="projects-grid">

                            {filteredProjects.map((project, index) => {
                                const projectId = getId(project);
                                const designer = getDesignerName(project);
                                const presenter = getPresenterName(project);
                                const status = normalizeStatus(project.status);
                                const briefUrl = getBriefUrl(project);
                                const description = getProjectDescription(project);

                                return (
                                    <article
                                        key={projectId || `project-${index}`}
                                        className="project-card"
                                        onClick={() => openProject(projectId)}
                                    >

                                        {/* Status: مستطيل بعرض الكارت */}

                                        <div
                                            className={`status-badge ${
                                                status === 'completed'
                                                    ? 'status-completed'
                                                    : 'status-progress'
                                            }`}
                                        >
                                            {getStatusLabel(status)}
                                        </div>

                                        <div className="title-row">

                                            <div className="project-icon">📁</div>

                                            <h3>{getProjectName(project)}</h3>

                                        </div>

                                        {description && (
                                            <p className="project-description">
                                                {description}
                                            </p>
                                        )}

                                        <div className="assignment-summary">

                                            <div className="assignment-row">
                                                <span>🎨 Designer</span>
                                                <strong className={designer ? 'assigned' : 'not-assigned'}>
                                                    {designer || 'غير معيّن'}
                                                </strong>
                                            </div>

                                            <div className="assignment-row">
                                                <span>🖥️ Presentation Designer</span>
                                                <strong className={presenter ? 'assigned' : 'not-assigned'}>
                                                    {presenter || 'غير معيّن'}
                                                </strong>
                                            </div>

                                        </div>

                                        <div className="project-info">

                                            <div>
                                                <span>البداية</span>
                                                <strong>
                                                    {formatDate(project.startDate)}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>الموعد النهائي</span>
                                                <strong>
                                                    {formatDate(project.deadline)}
                                                </strong>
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

                                        <div className="card-bottom">

                                            <button
                                                type="button"
                                                className="assignment-button"
                                                disabled={!projectId}
                                                onClick={(event) => {
                                                    event.stopPropagation();
                                                    openAssignments(projectId);
                                                }}
                                            >
                                                التعيينات
                                            </button>

                                            <div className="card-footer">
                                                <span>فتح التفاصيل</span>
                                                <b>←</b>
                                            </div>

                                        </div>

                                    </article>
                                );
                            })}

                        </div>
                    )}

                </section>

            </main>


            {/* Create Project Modal */}

            {showCreateModal && (
                <div
                    className="modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeCreateModal();
                        }
                    }}
                >

                    <div
                        className="modal"
                        onMouseDown={(event) => event.stopPropagation()}
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="create-project-title"
                    >

                        <div className="modal-header">

                            <div>
                                <h2 id="create-project-title">
                                    إنشاء مشروع جديد
                                </h2>

                                <p>
                                    أدخل بيانات المشروع وحدد الـ Coordinator المسؤول.
                                </p>
                            </div>

                            <button
                                type="button"
                                disabled={creatingProject}
                                onClick={closeCreateModal}
                                aria-label="إغلاق"
                            >
                                ×
                            </button>

                        </div>

                        <form onSubmit={handleCreateProject}>

                            {/* Project name */}

                            <div className="form-group">
                                <label htmlFor="projectName">
                                    <strong>اسم المشروع *</strong>
                                </label>

                                <input
                                    id="projectName"
                                    type="text"
                                    name="projectName"
                                    value={formData.projectName}
                                    onChange={handleInputChange}
                                    placeholder="اكتب اسم المشروع"
                                    required
                                    disabled={creatingProject}
                                />
                            </div>

                            {/* Brief */}

                            <div className="form-group">
                                <label htmlFor="briefFile">
                                    <strong>Brief</strong>
                                </label>

                                {/* مفيش accept، يعني أي نوع ملف مقبول */}
                                <input
                                    id="briefFile"
                                    type="file"
                                    onChange={handleBriefFileChange}
                                    disabled={creatingProject}
                                />

                                <small className="field-hint">
                                    أي نوع ملف (صورة، PDF، Word، Excel، ZIP...) - الحد الأقصى {MAX_BRIEF_SIZE_LABEL}
                                </small>

                                {briefFile && (
                                    <small>
                                        الملف المختار: {briefFile.name}
                                        {' — '}
                                        {(briefFile.size / (1024 * 1024)).toFixed(2)} MB
                                    </small>
                                )}

                                {creatingProject && briefFile && (
                                    <small>
                                        جاري رفع الملف وإنشاء المشروع...
                                    </small>
                                )}
                            </div>

                            {/* Description */}

                            <div className="form-group">
                                <label htmlFor="description">
                                    <strong>وصف المشروع</strong>
                                </label>

                                <textarea
                                    id="description"
                                    name="description"
                                    rows={4}
                                    value={formData.description}
                                    onChange={handleInputChange}
                                    placeholder="اكتب وصف المشروع..."
                                    disabled={creatingProject}
                                />
                            </div>

                            {/* Dates */}

                            <div className="form-grid">

                                <div className="form-group">
                                    <label htmlFor="startDate">
                                        <strong>تاريخ البداية</strong>
                                    </label>

                                    <input
                                        id="startDate"
                                        type="date"
                                        name="startDate"
                                        value={formData.startDate}
                                        onChange={handleInputChange}
                                        disabled={creatingProject}
                                    />
                                </div>

                                <div className="form-group">
                                    <label htmlFor="deadline">
                                        <strong>موعد التسليم</strong>
                                    </label>

                                    <input
                                        id="deadline"
                                        type="date"
                                        name="deadline"
                                        value={formData.deadline}
                                        onChange={handleInputChange}
                                        disabled={creatingProject}
                                    />
                                </div>

                            </div>

                            {/* Notes */}

                            <div className="form-group">
                                <label htmlFor="managerNotes">
                                    <strong>ملاحظات</strong>
                                </label>

                                <textarea
                                    id="managerNotes"
                                    name="managerNotes"
                                    rows={4}
                                    value={formData.managerNotes}
                                    onChange={handleInputChange}
                                    placeholder="أي ملاحظات خاصة بالمشروع"
                                    disabled={creatingProject}
                                />
                            </div>

                            {/* Coordinator */}

                            <div className="form-group">
                                <label htmlFor="assignedCoordinator">
                                    <strong>Coordinator *</strong>
                                </label>

                                <select
                                    id="assignedCoordinator"
                                    name="assignedCoordinator"
                                    value={formData.assignedCoordinator}
                                    onChange={handleInputChange}
                                    required
                                    disabled={
                                        creatingProject ||
                                        coordinatorsLoading ||
                                        coordinators.length === 0
                                    }
                                >

                                    <option value="">
                                        {coordinatorsLoading
                                            ? 'جاري تحميل Coordinators...'
                                            : coordinators.length === 0
                                                ? 'لا توجد حسابات Coordinator نشطة'
                                                : 'اختر الـ Coordinator'}
                                    </option>

                                    {coordinators.map(coordinator => {
                                        const id = getId(coordinator);

                                        return (
                                            <option
                                                key={id}
                                                value={id}
                                            >
                                                {coordinator.name ||
                                                    coordinator.email ||
                                                    id}

                                                {coordinator.email
                                                    ? ` — ${coordinator.email}`
                                                    : ''}
                                            </option>
                                        );
                                    })}

                                </select>
                            </div>

                            {/* Actions */}

                            <div className="modal-actions">

                                <button
                                    type="submit"
                                    className="save-button"
                                    disabled={
                                        creatingProject ||
                                        coordinatorsLoading ||
                                        coordinators.length === 0
                                    }
                                >
                                    {creatingProject
                                        ? 'جاري الإنشاء...'
                                        : 'إنشاء المشروع'}
                                </button>

                                <button
                                    type="button"
                                    className="cancel-button"
                                    disabled={creatingProject}
                                    onClick={closeCreateModal}
                                >
                                    إلغاء
                                </button>

                            </div>

                        </form>

                    </div>

                </div>
            )}


            <style>{`

                * {
                    box-sizing: border-box;
                }

                .coordinator-dashboard {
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

                button:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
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

                .refresh-button:hover:not(:disabled) {
                    background: #f8fafc;
                }

                .create-button:hover {
                    background: #1f2937;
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

                .stat-card > div:last-child {
                    min-width: 0;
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
                    overflow: hidden;
                    text-overflow: ellipsis;
                }

                .stat-card strong {
                    display: block;
                    color: #111827;
                    font-size: 21px;
                    font-weight: 900;
                }

                /* Projects Section */

                .projects-section {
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

                .projects-count {
                    padding: 6px 11px;
                    border-radius: 999px;
                    background: #f1f5f9;
                    color: #475569;
                    font-size: 10px;
                    font-weight: 900;
                    white-space: nowrap;
                }

                /* Filters */

                .filters-panel {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    margin-bottom: 15px;
                }

                .search-box {
                    flex: 1;
                    height: 41px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    border: 1px solid #e2e8f0;
                    border-radius: 9px;
                    padding: 0 11px;
                }

                .search-box input {
                    width: 100%;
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

                .filters-panel > select {
                    width: 180px;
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

                .clear-filter-button {
                    height: 41px;
                    padding: 0 13px;
                    border: 1px solid #fecdd3;
                    border-radius: 9px;
                    background: #ffffff;
                    color: #be123c;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 900;
                    white-space: nowrap;
                }

                /* Projects */

                .projects-grid {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 13px;
                }

                .project-card {
                    display: flex;
                    flex-direction: column;
                    min-width: 0;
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

                .project-card h3 {
                    min-width: 0;
                    margin: 0;
                    color: #111827;
                    font-size: 15px;
                    font-weight: 900;
                    overflow-wrap: anywhere;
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

                .assignment-summary {
                    border-top: 1px solid #eef2f7;
                    padding-top: 12px;
                    margin-bottom: 12px;
                }

                .assignment-row {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 10px;
                    padding: 4px 0;
                }

                .assignment-row span {
                    color: #94a3b8;
                    font-size: 9px;
                    white-space: nowrap;
                }

                .assignment-row strong {
                    max-width: 55%;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                    font-size: 10px;
                }

                .assignment-row strong.assigned { color: #475569; }
                .assignment-row strong.not-assigned { color: #94a3b8; }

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

                .card-bottom {
                    margin-top: auto;
                }

                .assignment-button {
                    width: 100%;
                    margin-top: 13px;
                    padding: 9px 12px;
                    border: 1px solid #e2e8f0;
                    border-radius: 9px;
                    background: #ffffff;
                    color: #334155;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 900;
                }

                .assignment-button:hover:not(:disabled) {
                    background: #f8fafc;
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
                    direction: rtl;
                }

                .modal-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-start;
                    gap: 15px;
                    margin-bottom: 20px;
                }

                .modal-header h2 {
                    margin: 0;
                    color: #111827;
                    font-size: 19px;
                    font-weight: 900;
                }

                .modal-header p {
                    margin: 5px 0 0;
                    color: #64748b;
                    font-size: 10px;
                }

                .modal-header > button {
                    width: 32px;
                    height: 32px;
                    flex-shrink: 0;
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

                .form-group textarea {
                    resize: vertical;
                    line-height: 1.7;
                }

                .form-grid {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 13px;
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

                .cancel-button,
                .save-button {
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

                    .filters-panel {
                        flex-direction: column;
                        align-items: stretch;
                    }

                    .filters-panel > select {
                        width: 100%;
                    }
                }

                @media (max-width: 600px) {
                    .stats-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }

                    .stat-card:last-child:nth-child(odd) {
                        grid-column: 1 / -1;
                    }

                    .projects-grid {
                        grid-template-columns: 1fr;
                    }

                    .form-grid {
                        grid-template-columns: 1fr;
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