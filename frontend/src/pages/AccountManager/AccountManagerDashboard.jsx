// frontend/src/pages/AccountManager/AccountManagerDashboard.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState
} from 'react';

import { useLocation, useNavigate } from 'react-router-dom';

import {
    createProjectWithBrief,
    getAccountManagerDashboardData,
    getActiveCoordinators
} from '../../services/accountManagerService';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    formatDate,
    getBriefInfo,
    getCheckpointStats,
    getCoordinatorName,
    getDesignerName,
    getPresenterName,
    getProjectSummary,
    getStatusLabel,
    isCompletedStatus
} from '../../utils/accountManagerHelpers';

// الحد الأقصى لحجم ملف الـ Brief (4MB بسبب حد Vercel على حجم الطلب).
// أي نوع ملف مقبول (صور، PDF، Word، Excel، ZIP...).
const MAX_BRIEF_SIZE = 4 * 1024 * 1024;
const MAX_BRIEF_SIZE_LABEL = '4MB';

// رسالة النجاح: تفضل ظاهرة ثانيتين ثم تختفي تدريجيًا على مدار ثانيتين
const SUCCESS_VISIBLE_MS = 2000;
const SUCCESS_FADE_MS = 2000;

// رابط البريف (بيرجع فاضي لو القيمة مش رابط حقيقي).
function getBriefUrl(project) {
    const value = String(
        project?.briefFileUrl ||
        project?.brief ||
        ''
    ).trim();

    return /^https?:\/\//i.test(value) ? value : '';
}

// كلاس لون الحالة (نفس ألوان صفحة المدير)
function getBadgeClass(status) {
    if (isCompletedStatus(status)) {
        return 'status-completed';
    }

    if (
        ['in-progress', 'in_progress', 'progress'].includes(status)
    ) {
        return 'status-progress';
    }

    if (status === 'pending') {
        return 'status-pending';
    }

    return 'status-default';
}

const EMPTY_FORM = {
    projectName: '',
    description: '',
    startDate: '',
    deadline: '',
    managerNotes: '',
    assignedCoordinator: ''
};

const AccountManagerDashboard = () => {
    const navigate = useNavigate();
    const location = useLocation();

    /* =========================================
       STATE
    ========================================= */

    const [user, setUser] = useState(null);

    const [projects, setProjects] = useState([]);
    const [coordinators, setCoordinators] = useState([]);

    const [coordinatorsLoading, setCoordinatorsLoading] = useState(false);

    const [loading, setLoading] = useState(true);
    const [creatingProject, setCreatingProject] = useState(false);

    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [successFading, setSuccessFading] = useState(false);

    const [showCreateModal, setShowCreateModal] = useState(false);

    const [formData, setFormData] = useState(EMPTY_FORM);

    const [briefFile, setBriefFile] = useState(null);

    const [refreshing, setRefreshing] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');

    const projectsRef = useRef(null);

    /* =========================================
       LOAD CURRENT USER
    ========================================= */

    useEffect(() => {
        const currentUser = getCurrentUser();

        if (!currentUser || currentUser.role !== 'account_manager') {
            navigate('/login', { replace: true });
            return;
        }

        setUser(currentUser);
    }, [navigate]);

    /* =========================================
       LOAD DASHBOARD
    ========================================= */

    // silent = تحديث من غير شاشة التحميل، عشان الصفحة متطلعش لفوق
    const loadDashboard = useCallback(async ({ silent = false } = {}) => {
        try {
            if (silent) {
                setRefreshing(true);
            } else {
                setLoading(true);
            }

            setError('');

            const result = await getAccountManagerDashboardData();

            setProjects(
                Array.isArray(result?.projects) ? result.projects : []
            );

            try {
                setCoordinatorsLoading(true);

                const available = await getActiveCoordinators();

                setCoordinators(Array.isArray(available) ? available : []);
            } catch (coordinatorError) {
                console.error(
                    'Failed to load Coordinators:',
                    coordinatorError
                );

                setCoordinators([]);
            } finally {
                setCoordinatorsLoading(false);
            }
        } catch (err) {
            console.error('Account Manager Dashboard Error:', err);

            if (err?.status === 401 || err?.status === 403) {
                navigate('/login', { replace: true });
                return;
            }

            setError(err?.message || 'حدث خطأ أثناء تحميل المشاريع.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [navigate]);

    useEffect(() => {
        if (!user) return;

        loadDashboard();
    }, [user, loadDashboard]);

    /* =========================================
       Success Toast Timer
       - تظهر في نص الصفحة ثانيتين
       - بعدها تختفي تدريجيًا على مدار ثانيتين
    ========================================= */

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

    /* =========================================
       STATISTICS
    ========================================= */

    const statistics = useMemo(() => {
        const total = projects.length;

        const completed = projects.filter((project) =>
            isCompletedStatus(project?.status)
        ).length;

        const withDeadline = projects.filter((project) =>
            Boolean(project?.deadline)
        ).length;

        return {
            total,
            completed,
            inProgress: total - completed,
            withDeadline
        };
    }, [projects]);

    /* =========================================
       FILTER + SCROLL TO PROJECTS
    ========================================= */

    const filteredProjects = useMemo(() => {
        const query = searchTerm.trim().toLowerCase();

        return projects.filter((project) => {
            const searchable = [
                project?.projectName,
                project?.description,
                getBriefInfo(project).text,
                project?.briefName,
                getCoordinatorName(project, coordinators)
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            const matchesSearch = !query || searchable.includes(query);

            let matchesStatus = true;

            if (statusFilter === 'completed') {
                matchesStatus = isCompletedStatus(project?.status);
            }

            if (statusFilter === 'in-progress') {
                matchesStatus = !isCompletedStatus(project?.status);
            }

            return matchesSearch && matchesStatus;
        });
    }, [projects, coordinators, searchTerm, statusFilter]);

    const scrollToProjects = useCallback(() => {
        projectsRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    }, []);

    const showProjects = (filter) => {
        setStatusFilter(filter);
        setSearchTerm('');
        scrollToProjects();
    };

    // لو جاي من /account-manager/dashboard#projects ينزل للمشاريع بعد التحميل
    useEffect(() => {
        if (!user || loading || location.hash !== '#projects') return;

        scrollToProjects();
    }, [user, loading, location.hash, location.key, scrollToProjects]);

    /* =========================================
       FORM HANDLING
    ========================================= */

    const handleInputChange = (event) => {
        const { name, value } = event.target;

        setFormData((current) => ({
            ...current,
            [name]: value
        }));
    };

    const resetForm = () => {
        setFormData(EMPTY_FORM);
        setBriefFile(null);

        const fileInput = document.getElementById('briefFile');

        if (fileInput) {
            fileInput.value = '';
        }
    };

    // اختيار ملف البريف: أي نوع ملف مسموح، مع حد أقصى للحجم فقط
    const handleBriefChange = (event) => {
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

    const openCreateModal = () => {
        setError('');
        setSuccess('');
        resetForm();
        setShowCreateModal(true);
    };

    const closeCreateModal = () => {
        if (creatingProject) return;

        resetForm();
        setShowCreateModal(false);
    };

    /* =========================================
       CREATE PROJECT
       (الملف يُرفع عن طريق الـ Backend وليس Firebase Storage)
    ========================================= */

    const handleCreateProject = async (event) => {
        event.preventDefault();

        if (!formData.projectName.trim()) {
            setError('من فضلك اكتب اسم المشروع.');
            return;
        }

        if (!formData.assignedCoordinator) {
            setError('من فضلك اختار الـ Coordinator المسؤول عن المشروع.');
            return;
        }

        try {
            setCreatingProject(true);
            setError('');
            setSuccess('');

            await createProjectWithBrief({
                projectName: formData.projectName.trim(),
                assignedCoordinator: formData.assignedCoordinator,
                description: formData.description.trim(),
                startDate: formData.startDate || null,
                deadline: formData.deadline || null,
                managerNotes: formData.managerNotes.trim(),
                briefFile
            });

            resetForm();
            setShowCreateModal(false);

            setSuccess(
                'تم إنشاء المشروع بنجاح وتم إرسال إشعار للـ Coordinator.'
            );

            await loadDashboard({ silent: true });
        } catch (err) {
            console.error('Create Project Error:', err);

            setError(err?.message || 'حدث خطأ أثناء إنشاء المشروع.');
        } finally {
            setCreatingProject(false);
        }
    };

    /* =========================================
       NAVIGATION
    ========================================= */

    const handleOpenProject = (project) => {
        const projectId = project?._id || project?.id;

        if (!projectId) return;

        navigate(`/account-manager/projects/${projectId}`);
    };

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (err) {
            console.error('Logout Error:', err);
        } finally {
            navigate('/login', { replace: true });
        }
    };

    /* =========================================
       LOADING
    ========================================= */

    if (!user || loading) {
        return <Loading fullScreen message="Account Manager..." />;
    }

    /* =========================================
       RENDER
    ========================================= */

    return (
        <div className="account-manager-page">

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
                            onClick={() => loadDashboard({ silent: true })}
                            disabled={refreshing}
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

                        <button
                            type="button"
                            className="refresh-button"
                            onClick={() => showProjects('all')}
                        >
                            كل المشاريع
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

                    <div
                        className="stat-card clickable"
                        role="button"
                        tabIndex={0}
                        onClick={() => showProjects('all')}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') showProjects('all');
                        }}
                    >
                        <div className="stat-icon">📁</div>
                        <div>
                            <span>إجمالي المشاريع</span>
                            <strong>{statistics.total}</strong>
                        </div>
                    </div>

                    <div
                        className="stat-card clickable"
                        role="button"
                        tabIndex={0}
                        onClick={() => showProjects('in-progress')}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') showProjects('in-progress');
                        }}
                    >
                        <div className="stat-icon">🔄</div>
                        <div>
                            <span>جاري التجهيز</span>
                            <strong>{statistics.inProgress}</strong>
                        </div>
                    </div>

                    <div
                        className="stat-card clickable"
                        role="button"
                        tabIndex={0}
                        onClick={() => showProjects('completed')}
                        onKeyDown={(event) => {
                            if (event.key === 'Enter') showProjects('completed');
                        }}
                    >
                        <div className="stat-icon">✅</div>
                        <div>
                            <span>مكتملة</span>
                            <strong>{statistics.completed}</strong>
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-icon">📅</div>
                        <div>
                            <span>لها موعد تسليم</span>
                            <strong>{statistics.withDeadline}</strong>
                        </div>
                    </div>

                </section>


                {/* Projects Section */}

                <section
                    id="projects"
                    ref={projectsRef}
                    className="projects-section"
                >

                    <div className="section-header">
                        <div>
                            <h2>My Projects</h2>
                        </div>
                        <span className="results-count">
                            {filteredProjects.length} مشروع
                        </span>
                    </div>

                    <div className="filters-bar">

                        <div className="search-box">
                            <span>🔎</span>

                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(event) =>
                                    setSearchTerm(event.target.value)
                                }
                                placeholder="ابحث عن مشروع..."
                            />

                            {searchTerm && (
                                <button
                                    type="button"
                                    onClick={() => setSearchTerm('')}
                                    aria-label="مسح البحث"
                                >
                                    ×
                                </button>
                            )}
                        </div>

                        <div className="status-filters">
                            {[
                                ['all', 'الكل'],
                                ['in-progress', 'جاري التجهيز'],
                                ['completed', 'مكتمل']
                            ].map(([value, label]) => (
                                <button
                                    key={value}
                                    type="button"
                                    className={
                                        statusFilter === value ? 'active' : ''
                                    }
                                    onClick={() => setStatusFilter(value)}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                    </div>

                    {projects.length === 0 ? (

                        <div className="empty-state">

                            <div className="empty-icon">📁</div>

                            <h3>لا توجد مشاريع حتى الآن</h3>

                            <p>ابدأ بإنشاء أول مشروع لك.</p>

                            <button type="button" onClick={openCreateModal}>
                                إنشاء مشروع
                            </button>

                        </div>

                    ) : filteredProjects.length === 0 ? (

                        <div className="empty-state">
                            <div className="empty-icon">🔎</div>
                            <h3>لا توجد نتائج</h3>
                            <p>جرّب تغيير البحث أو الفلتر.</p>
                        </div>

                    ) : (

                        <div className="projects-grid">

                            {filteredProjects.map((project) => {
                                const projectId = project?._id || project?.id;
                                const description = getProjectSummary(project);
                                const checkpoints = getCheckpointStats(project);
                                const briefUrl = getBriefUrl(project);

                                return (
                                    <article
                                        key={projectId}
                                        className="project-card"
                                        onClick={() => handleOpenProject(project)}
                                    >

                                        {/* Status: مستطيل بعرض الكارت */}

                                        <div
                                            className={`status-badge ${getBadgeClass(
                                                project?.status
                                            )}`}
                                        >
                                            {getStatusLabel(project?.status)}
                                        </div>

                                        <div className="title-row">

                                            <div className="project-icon">📁</div>

                                            <h3>
                                                {project?.projectName ||
                                                    'مشروع بدون اسم'}
                                            </h3>

                                        </div>

                                        {description && (
                                            <p className="project-description">
                                                {description}
                                            </p>
                                        )}

                                        <p className="project-coordinator">
                                            <strong>Coordinator المسؤول: </strong>
                                            {getCoordinatorName(
                                                project,
                                                coordinators
                                            )}
                                        </p>

                                        <div className="project-info">

                                            <div>
                                                <span>البداية</span>
                                                <strong>
                                                    {formatDate(
                                                        project?.startDate
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Deadline</span>
                                                <strong>
                                                    {formatDate(
                                                        project?.deadline
                                                    )}
                                                </strong>
                                            </div>

                                        </div>

                                        {checkpoints.total > 0 && (
                                            <div className="progress-section">

                                                <div className="progress-header">
                                                    <span>المراحل</span>
                                                    <strong>
                                                        {checkpoints.done}/
                                                        {checkpoints.total} ·{' '}
                                                        {checkpoints.percent}%
                                                    </strong>
                                                </div>

                                                <div className="progress-track">
                                                    <div
                                                        className="progress-fill"
                                                        style={{
                                                            width: `${checkpoints.percent}%`
                                                        }}
                                                    />
                                                </div>

                                            </div>
                                        )}

                                        <div className="project-team">

                                            <div>
                                                <span>Designer</span>
                                                <strong>
                                                    {getDesignerName(project) ||
                                                        'Not Found'}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>Presentation</span>
                                                <strong>
                                                    {getPresenterName(project) ||
                                                        'Not Found'}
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
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeCreateModal();
                        }
                    }}
                >

                    <div
                        className="modal"
                        onMouseDown={(event) => event.stopPropagation()}
                    >

                        <div className="modal-header">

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

                            {/* Project Name */}

                            <div className="form-group">

                                <label htmlFor="projectName">
                                    <strong>اسم المشروع</strong>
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
                                    onChange={handleBriefChange}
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
                                    <strong>Coordinator</strong>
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

                                    {coordinators.map((coordinator) => {
                                        const id =
                                            coordinator._id || coordinator.id;

                                        return (
                                            <option key={id} value={id}>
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

                .account-manager-page {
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
                    opacity: 0.6;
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

                /* Stats */

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(4, minmax(0, 1fr));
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

                .stat-card.clickable {
                    cursor: pointer;
                }

                .stat-card.clickable:hover {
                    border-color: #cbd5e1;
                }

                .projects-section {
                    scroll-margin-top: 90px;
                }

                .results-count {
                    color: #64748b;
                    font-size: 11px;
                }

                /* Search + Filters */

                .filters-bar {
                    display: flex;
                    flex-wrap: wrap;
                    align-items: center;
                    gap: 12px;
                    margin-bottom: 15px;
                }

                .search-box {
                    flex: 1;
                    min-width: 220px;
                    height: 40px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    padding: 0 12px;
                    border: 1px solid #e2e8f0;
                    border-radius: 9px;
                }

                .search-box input {
                    width: 100%;
                    border: 0;
                    outline: 0;
                    background: transparent;
                    font-family: inherit;
                    font-size: 12px;
                }

                .search-box button {
                    border: 0;
                    background: transparent;
                    color: #94a3b8;
                    font-size: 18px;
                    cursor: pointer;
                }

                .status-filters {
                    display: flex;
                    gap: 5px;
                    padding: 3px;
                    border-radius: 9px;
                    background: #f1f5f9;
                }

                .status-filters button {
                    min-height: 34px;
                    padding: 0 12px;
                    border: 0;
                    border-radius: 7px;
                    background: transparent;
                    color: #64748b;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 800;
                    cursor: pointer;
                }

                .status-filters button.active {
                    background: #ffffff;
                    color: #111827;
                    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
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
                    min-width: 0;
                    margin: 0;
                    color: #111827;
                    font-size: 15px;
                    font-weight: 900;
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

                .project-coordinator {
                    margin: 0 0 13px;
                    color: #64748b;
                    font-size: 10px;
                }

                .project-coordinator strong {
                    color: #475569;
                    font-weight: 900;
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

                .progress-section {
                    padding-top: 12px;
                }

                .progress-header {
                    display: flex;
                    justify-content: space-between;
                    margin-bottom: 5px;
                    font-size: 9px;
                }

                .progress-header span {
                    color: #94a3b8;
                }

                .progress-track {
                    height: 5px;
                    background: #e5e7eb;
                    border-radius: 999px;
                    overflow: hidden;
                }

                .progress-fill {
                    height: 100%;
                    background: #334155;
                    border-radius: inherit;
                }

                .project-team {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 8px;
                    padding-top: 12px;
                }

                .project-team span {
                    display: block;
                    color: #94a3b8;
                    font-size: 8px;
                    margin-bottom: 4px;
                }

                .project-team strong {
                    display: block;
                    overflow: hidden;
                    text-overflow: ellipsis;
                    white-space: nowrap;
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
                    overflow-x: hidden;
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

                .modal-header > button:disabled {
                    opacity: 0.5;
                    cursor: not-allowed;
                }

                .form-group {
                    display: flex;
                    flex-direction: column;
                    gap: 7px;
                    margin-bottom: 14px;
                    min-width: 0;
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
                    overflow-wrap: anywhere;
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
                    opacity: 0.7;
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

                .form-grid input[type="date"] {
                    direction: ltr;
                    text-align: left;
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

                .cancel-button:disabled,
                .save-button:disabled {
                    opacity: 0.55;
                    cursor: not-allowed;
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
                        grid-template-columns: repeat(2, minmax(0, 1fr));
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
                }

                @media (max-width: 600px) {
                    .projects-grid {
                        grid-template-columns: 1fr;
                    }

                    .search-box {
                        flex-basis: 100%;
                    }

                    .status-filters {
                        width: 100%;
                    }

                    .status-filters button {
                        flex: 1;
                    }

                    .form-grid {
                        grid-template-columns: 1fr;
                        gap: 0;
                    }
                }

                @media (max-width: 400px) {
                    .stats-grid {
                        grid-template-columns: 1fr;
                    }

                    .modal-actions button {
                        flex: 1;
                    }
                }

            `}</style>

        </div>
    );
};

export default AccountManagerDashboard;