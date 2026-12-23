// frontend/src/pages/Designer/DesignerDashboard.jsx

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

import { getMyProjects } from '../../services/designerService';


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

function isCompletedStatus(status) {
    return ['completed', 'complete', 'done'].includes(status);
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
            return 'جاري التجهيز';

        case 'pending':
            return 'معلق';

        default:
            return status || 'غير محدد';
    }
}

function getStatusClass(status) {
    if (isCompletedStatus(status)) return 'status-completed';

    if (['in-progress', 'in_progress', 'progress'].includes(status)) {
        return 'status-progress';
    }

    if (status === 'pending') return 'status-pending';

    return 'status-default';
}

function isUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim());
}

/** نص مختصر للوصف (لا يعرض الروابط الخام) */
function getProjectSummary(project) {
    const brief = String(project?.brief || '').trim();

    if (brief && !isUrl(brief)) return brief;

    return project?.description || 'لا يوجد وصف للمشروع.';
}

/**
 * يحدد دور المصمم الحالي في المشروع:
 * main | presentation | both | assigned
 * (assigned = المشروع جاي من السيرفر لكن لم نستطع مطابقة الـ ID)
 */
function getAssignmentType(project, user) {
    const userIds = [
        getId(user),
        user?.firebaseUid,
        user?.uid
    ]
        .filter(Boolean)
        .map(String);

    const designerIds = [
        project?.assignedDesignerId,
        getId(project?.assignedDesigner),
        project?.assignedDesigner?.firebaseUid
    ]
        .filter(Boolean)
        .map(String);

    const presenterIds = [
        project?.assignedPresenterId,
        getId(project?.assignedPresenter),
        project?.assignedPresenter?.firebaseUid
    ]
        .filter(Boolean)
        .map(String);

    const isMain = designerIds.some((id) => userIds.includes(id));
    const isPresenter = presenterIds.some((id) => userIds.includes(id));

    if (isMain && isPresenter) return 'both';
    if (isMain) return 'main';
    if (isPresenter) return 'presentation';

    return 'assigned';
}

/**
 * حماية إضافية: السيرفر هو المسؤول عن إرجاع مشاريع المصمم فقط،
 * لكن لو المشروع فيه تعيينات واضحة لمصممين آخرين ومفيش أي ربط
 * بالمستخدم الحالي، نستبعده.
 */
function belongsToUser(project, user) {
    const type = getAssignmentType(project, user);

    if (type !== 'assigned') return true;

    const hasExplicitAssignees = Boolean(
        project?.assignedDesignerId ||
        project?.assignedPresenterId ||
        getId(project?.assignedDesigner) ||
        getId(project?.assignedPresenter)
    );

    // لو مفيش بيانات تعيين نقدر نقارن بيها، نثق في السيرفر
    return !hasExplicitAssignees;
}

const ROLE_LABELS = {
    main: 'Designer',
    presentation: 'Presentation Designer',
    both: 'Designer والعرض',
    assigned: 'مشروع متعيّن'
};

const ROLE_TABS = [
    { value: 'all', label: 'الكل' },
    { value: 'main', label: 'مشاريع التصميم' },
    { value: 'presentation', label: 'مشاريع العروض' },
    { value: 'both', label: 'تصميم + عرض' }
];

function isOverdue(project) {
    if (!project?.deadline || isCompletedStatus(project?.status)) {
        return false;
    }

    const deadline = new Date(project.deadline);

    if (Number.isNaN(deadline.getTime())) return false;

    return deadline.getTime() < Date.now();
}


/* =========================================================
   Component
========================================================= */

export default function DesignerDashboard() {
    const navigate = useNavigate();
    const location = useLocation();

    // نقطة النزول لما المستخدم يضغط "كل المشاريع"
    const projectsSectionRef = useRef(null);

    const [user, setUser] = useState(null);
    const [projects, setProjects] = useState([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');

    const [search, setSearch] = useState('');
    const [roleTab, setRoleTab] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');
    const [sortBy, setSortBy] = useState('deadline');


    /* =====================================================
       Authentication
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
       Load Projects (assigned to me only)
    ===================================================== */

    const loadProjects = useCallback(
        async (showLoader = true) => {
            try {
                if (showLoader) {
                    setLoading(true);
                } else {
                    setRefreshing(true);
                }

                setError('');

                const currentUser = verifyUser();

                if (!currentUser) return;

                const data = await getMyProjects();

                const list = Array.isArray(data) ? data : [];

                setProjects(
                    list.filter((project) =>
                        belongsToUser(project, currentUser)
                    )
                );
            } catch (err) {
                console.error('Designer Dashboard Error:', err);

                if (err?.status === 401 || err?.status === 403) {
                    navigate('/login', { replace: true });
                    return;
                }

                setError(err?.message || 'تعذر تحميل المشاريع.');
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
        loadProjects();
    }, [loadProjects]);


    /* =====================================================
       Derived data
    ===================================================== */

    const projectsWithRole = useMemo(
        () =>
            projects.map((project) => ({
                project,
                role: getAssignmentType(project, user)
            })),
        [projects, user]
    );

    const statistics = useMemo(() => {
        const completed = projects.filter((project) =>
            isCompletedStatus(project?.status)
        ).length;

        return {
            total: projects.length,
            active: projects.length - completed,
            completed,
            overdue: projects.filter(isOverdue).length
        };
    }, [projects]);

    const filteredProjects = useMemo(() => {
        const query = search.trim().toLowerCase();

        const result = projectsWithRole.filter(({ project, role }) => {
            if (query) {
                const searchable = [
                    getProjectName(project),
                    project?.brief,
                    project?.description,
                    project?.coordinatorNotes
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase();

                if (!searchable.includes(query)) return false;
            }

            if (roleTab !== 'all' && role !== roleTab) return false;

            if (statusFilter === 'active') {
                return !isCompletedStatus(project?.status);
            }

            if (statusFilter === 'completed') {
                return isCompletedStatus(project?.status);
            }

            if (statusFilter === 'overdue') {
                return isOverdue(project);
            }

            return true;
        });

        result.sort((a, b) => {
            if (sortBy === 'name') {
                return getProjectName(a.project).localeCompare(
                    getProjectName(b.project),
                    'ar'
                );
            }

            if (sortBy === 'newest') {
                return (
                    new Date(b.project?.createdAt || 0).getTime() -
                    new Date(a.project?.createdAt || 0).getTime()
                );
            }

            // deadline: الأقرب أولًا، وبدون موعد في الآخر
            return (
                new Date(a.project?.deadline || '9999-12-31').getTime() -
                new Date(b.project?.deadline || '9999-12-31').getTime()
            );
        });

        return result;
    }, [projectsWithRole, search, roleTab, statusFilter, sortBy]);

    const hasActiveFilters =
        Boolean(search) ||
        roleTab !== 'all' ||
        statusFilter !== 'all';

    const clearFilters = () => {
        setSearch('');
        setRoleTab('all');
        setStatusFilter('all');
    };


    /* =====================================================
       Actions
    ===================================================== */

    const openProject = (projectId) => {
        if (!projectId) return;

        navigate(`/designer/projects/${projectId}`);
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


    /* =====================================================
       Scroll to projects
    ===================================================== */

    const scrollToProjects = useCallback(() => {
        projectsSectionRef.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    }, []);

    // لو الرابط فيه #projects ينزل للمشاريع بعد التحميل
    useEffect(() => {
        if (loading || location.hash !== '#projects') return undefined;

        const timer = setTimeout(scrollToProjects, 100);

        return () => clearTimeout(timer);
    }, [loading, location.hash, location.key, scrollToProjects]);

    const showAllProjects = () => {
        clearFilters();
        scrollToProjects();
    };


    /* =====================================================
       Loading
    ===================================================== */

    if (loading) {
        return (
            <Loading
                fullScreen
                message="جاري تحميل مشاريعك..."
            />
        );
    }


    /* =====================================================
       Render
    ===================================================== */

    return (
        <div className="designer-dashboard">

            <Navbar
                user={user}
                onLogout={handleLogout}
                title="OSTUDIO"
            />

            <main className="projects-container">

                {/* Header */}

                <section className="page-header">

                    <div>
                        <h1>مشاريعي</h1>
                        <p>
                            المشاريع المطلوبة منك فقط، سواء كمصمم
                            للمشروع أو للعرض.
                        </p>
                    </div>

                    <button
                        type="button"
                        className="refresh-button"
                        disabled={refreshing}
                        onClick={() => loadProjects(false)}
                    >
                        {refreshing ? 'جاري التحديث...' : 'تحديث'}
                    </button>

                </section>


                {/* Error */}

                {error && (
                    <div className="error-box">
                        <div>
                            <strong>حدث خطأ</strong>
                            <p>{error}</p>
                        </div>

                        <button
                            type="button"
                            onClick={() => loadProjects()}
                        >
                            إعادة المحاولة
                        </button>
                    </div>
                )}


                {/* Stats */}

                <section className="stats-grid">

                    <div className="stat-card">
                        <span>إجمالي مشاريعي</span>
                        <strong>{statistics.total}</strong>
                    </div>

                    <div className="stat-card">
                        <span>قيد العمل</span>
                        <strong>{statistics.active}</strong>
                    </div>

                    <div className="stat-card">
                        <span>مكتملة</span>
                        <strong>{statistics.completed}</strong>
                    </div>

                    <div className="stat-card warning">
                        <span>متأخرة</span>
                        <strong>{statistics.overdue}</strong>
                    </div>

                </section>


                {/* كل المشاريع */}

                <button
                    type="button"
                    className="all-projects-button"
                    onClick={showAllProjects}
                >
                    <span className="all-projects-icon" aria-hidden="true">📁</span>
                    <strong>كل المشاريع</strong>
                    <b aria-hidden="true">↓</b>
                </button>


                {/* Role tabs */}

                <div
                    id="projects"
                    ref={projectsSectionRef}
                    className="role-tabs"
                    role="tablist"
                >
                    {ROLE_TABS.map((tab) => (
                        <button
                            key={tab.value}
                            type="button"
                            role="tab"
                            aria-selected={roleTab === tab.value}
                            className={roleTab === tab.value ? 'active' : ''}
                            onClick={() => setRoleTab(tab.value)}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>


                {/* Toolbar */}

                <section className="toolbar">

                    <div className="search-box">
                        <span aria-hidden="true">🔎</span>

                        <input
                            type="text"
                            value={search}
                            placeholder="ابحث باسم المشروع أو الوصف..."
                            onChange={(event) =>
                                setSearch(event.target.value)
                            }
                        />

                        {search && (
                            <button
                                type="button"
                                aria-label="مسح البحث"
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
                        aria-label="تصفية حسب الحالة"
                    >
                        <option value="all">كل الحالات</option>
                        <option value="active">قيد العمل</option>
                        <option value="completed">مكتملة</option>
                        <option value="overdue">متأخرة</option>
                    </select>

                    <select
                        value={sortBy}
                        onChange={(event) =>
                            setSortBy(event.target.value)
                        }
                        aria-label="ترتيب المشاريع"
                    >
                        <option value="deadline">الأقرب موعدًا</option>
                        <option value="newest">الأحدث</option>
                        <option value="name">الاسم</option>
                    </select>

                </section>


                {/* Results count */}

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


                {/* Projects */}

                {filteredProjects.length === 0 ? (
                    <section className="empty-state">

                        <div className="empty-icon">🎨</div>

                        <h2>
                            {projects.length === 0
                                ? 'لا توجد مشاريع مطلوبة منك'
                                : 'لا يوجد مشروع يطابق الفلاتر'}
                        </h2>

                        <p>
                            {projects.length === 0
                                ? 'عندما يعيّنك المنسق على مشروع سيظهر هنا تلقائيًا.'
                                : 'جرّب تغيير البحث أو مسح الفلاتر.'}
                        </p>

                        {hasActiveFilters && (
                            <button
                                type="button"
                                className="clear-button"
                                onClick={clearFilters}
                            >
                                مسح الفلاتر
                            </button>
                        )}

                    </section>
                ) : (
                    <section className="projects-grid">

                        {filteredProjects.map(({ project, role }) => {
                            const projectId = getId(project);
                            const overdue = isOverdue(project);

                            return (
                                <article
                                    className="project-card"
                                    key={projectId || getProjectName(project)}
                                    onClick={() => openProject(projectId)}
                                >

                                    <div className="card-top">

                                        <span className={`role-badge role-${role}`}>
                                            {ROLE_LABELS[role]}
                                        </span>

                                        <span
                                            className={`status-badge ${getStatusClass(
                                                project?.status
                                            )}`}
                                        >
                                            {getStatusLabel(project?.status)}
                                        </span>

                                    </div>

                                    <h2 dir="auto">
                                        {getProjectName(project)}
                                    </h2>

                                    <p className="project-summary" dir="auto">
                                        {getProjectSummary(project)}
                                    </p>

                                    <div className="project-meta">

                                        <div>
                                            <span>البداية</span>
                                            <strong>
                                                {formatDate(project?.startDate)}
                                            </strong>
                                        </div>

                                        <div>
                                            <span>الموعد النهائي</span>
                                            <strong
                                                className={overdue ? 'overdue-text' : ''}
                                            >
                                                {formatDate(project?.deadline)}
                                                {overdue && ' (متأخر)'}
                                            </strong>
                                        </div>

                                    </div>

                                    <button
                                        type="button"
                                        className="open-button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            openProject(projectId);
                                        }}
                                        disabled={!projectId}
                                    >
                                        فتح المشروع
                                        <span aria-hidden="true">←</span>
                                    </button>

                                </article>
                            );
                        })}

                    </section>
                )}

            </main>


            <style>{`

                * {
                    box-sizing: border-box;
                }

                .designer-dashboard {
                    min-height: 100vh;
                    background: #f5f7fb;
                    color: #172033;
                    direction: rtl;
                }

                .projects-container {
                    width: min(1440px, calc(100% - 48px));
                    margin: 0 auto;
                    padding: 105px 0 60px;
                }


                /* Header */

                .page-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: flex-end;
                    gap: 20px;
                    margin-bottom: 22px;
                }

                .page-header h1 {
                    margin: 0;
                    font-size: 30px;
                    font-weight: 900;
                    color: #111827;
                }

                .page-header p {
                    margin: 8px 0 0;
                    color: #64748b;
                    font-size: 13px;
                }

                .refresh-button {
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    background: #ffffff;
                    color: #334155;
                    padding: 10px 16px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 800;
                }

                .refresh-button:hover:not(:disabled) {
                    background: #f8fafc;
                }

                .refresh-button:disabled {
                    opacity: 0.55;
                    cursor: not-allowed;
                }


                /* Error */

                .error-box {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    gap: 20px;
                    background: #fff1f2;
                    border: 1px solid #fecdd3;
                    border-radius: 14px;
                    padding: 16px 18px;
                    margin-bottom: 20px;
                    color: #9f1239;
                }

                .error-box strong {
                    font-size: 15px;
                }

                .error-box p {
                    margin: 5px 0 0;
                    font-size: 13px;
                }

                .error-box button {
                    border: 0;
                    background: #9f1239;
                    color: #ffffff;
                    border-radius: 8px;
                    padding: 9px 14px;
                    cursor: pointer;
                    font-family: inherit;
                    font-weight: 700;
                }


                /* Stats */

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(4, minmax(0, 1fr));
                    gap: 12px;
                    margin-bottom: 18px;
                }

                .stat-card {
                    background: #ffffff;
                    border: 1px solid #e8edf4;
                    border-radius: 14px;
                    padding: 16px 18px;
                }

                .stat-card span {
                    display: block;
                    color: #64748b;
                    font-size: 12px;
                    margin-bottom: 6px;
                }

                .stat-card strong {
                    display: block;
                    color: #1e293b;
                    font-size: 26px;
                    font-weight: 900;
                }

                .stat-card.warning strong {
                    color: #be123c;
                }


                /* All projects button */

                .all-projects-button {
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    width: 100%;
                    margin-bottom: 18px;
                    padding: 14px 16px;
                    border: 1px solid #e8edf4;
                    border-radius: 14px;
                    background: #ffffff;
                    color: #111827;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 14px;
                    text-align: right;
                }

                .all-projects-button:hover {
                    border-color: #cbd5e1;
                    background: #f8fafc;
                }

                .all-projects-icon {
                    font-size: 22px;
                }

                .all-projects-button b {
                    margin-inline-start: auto;
                    font-size: 18px;
                    color: #475569;
                }


                /* Role tabs */

                .role-tabs {
                    scroll-margin-top: 95px;
                    display: flex;
                    gap: 5px;
                    padding: 5px;
                    background: #e9eef5;
                    border-radius: 12px;
                    margin-bottom: 16px;
                    overflow-x: auto;
                }

                .role-tabs button {
                    border: 0;
                    background: transparent;
                    color: #64748b;
                    cursor: pointer;
                    padding: 10px 18px;
                    border-radius: 9px;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 800;
                    white-space: nowrap;
                }

                .role-tabs button:hover {
                    color: #334155;
                }

                .role-tabs button.active {
                    background: #ffffff;
                    color: #111827;
                    box-shadow: 0 2px 7px rgba(15, 23, 42, 0.08);
                }


                /* Toolbar */

                .toolbar {
                    display: flex;
                    gap: 10px;
                    margin-bottom: 16px;
                }

                .search-box {
                    flex: 1;
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    height: 44px;
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    padding: 0 13px;
                    background: #ffffff;
                }

                .search-box input {
                    flex: 1;
                    min-width: 0;
                    border: 0;
                    outline: 0;
                    background: transparent;
                    font-family: inherit;
                    font-size: 13px;
                    color: #334155;
                }

                .search-box button {
                    border: 0;
                    background: transparent;
                    color: #94a3b8;
                    cursor: pointer;
                    font-size: 18px;
                }

                .toolbar select {
                    width: 170px;
                    height: 44px;
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    background: #ffffff;
                    padding: 0 12px;
                    font-family: inherit;
                    font-size: 13px;
                    color: #334155;
                    outline: 0;
                }


                /* Results */

                .results-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 14px;
                }

                .results-header > div {
                    display: flex;
                    align-items: baseline;
                    gap: 6px;
                }

                .results-header strong {
                    font-size: 17px;
                    color: #334155;
                }

                .results-header span {
                    color: #64748b;
                    font-size: 12px;
                }

                .results-header button {
                    border: 0;
                    background: transparent;
                    color: #475569;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 12px;
                    font-weight: 800;
                    text-decoration: underline;
                    text-underline-offset: 3px;
                }


                /* Cards */

                .projects-grid {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 16px;
                }

                .project-card {
                    display: flex;
                    flex-direction: column;
                    background: #ffffff;
                    border: 1px solid #e8edf4;
                    border-radius: 16px;
                    padding: 20px;
                    cursor: pointer;
                    transition: transform 0.2s, box-shadow 0.2s, border-color 0.2s;
                }

                .project-card:hover {
                    transform: translateY(-3px);
                    border-color: #cbd5e1;
                    box-shadow: 0 14px 30px rgba(15, 23, 42, 0.08);
                }

                .card-top {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 8px;
                    margin-bottom: 14px;
                }

                .role-badge {
                    border-radius: 8px;
                    padding: 5px 9px;
                    font-size: 12px;
                    font-weight: 800;
                    background: #f1f5f9;
                    color: #475569;
                }

                .role-badge.role-main {
                    background: #ede9fe;
                    color: #5b21b6;
                }

                .role-badge.role-presentation {
                    background: #cffafe;
                    color: #155e75;
                }

                .role-badge.role-both {
                    background: #fce7f3;
                    color: #9d174d;
                }

                .status-badge {
                    display: inline-flex;
                    align-items: center;
                    border-radius: 999px;
                    padding: 5px 10px;
                    font-size: 12px;
                    font-weight: 800;
                    white-space: nowrap;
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

                .project-card h2 {
                    margin: 0 0 8px;
                    font-size: 18px;
                    font-weight: 900;
                    color: #111827;
                    overflow-wrap: anywhere;
                }

                .project-summary {
                    margin: 0 0 16px;
                    min-height: 46px;
                    color: #64748b;
                    font-size: 13px;
                    line-height: 1.8;
                    display: -webkit-box;
                    -webkit-line-clamp: 2;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                }

                .project-meta {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 10px;
                    margin-top: auto;
                    border-top: 1px solid #eef2f7;
                    padding-top: 14px;
                }

                .project-meta span {
                    display: block;
                    color: #94a3b8;
                    font-size: 11px;
                    margin-bottom: 4px;
                }

                .project-meta strong {
                    display: block;
                    color: #334155;
                    font-size: 12px;
                }

                .overdue-text {
                    color: #be123c !important;
                }

                .open-button {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    width: 100%;
                    margin-top: 16px;
                    border: 0;
                    border-radius: 10px;
                    background: #111827;
                    color: #ffffff;
                    padding: 12px 14px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 800;
                }

                .open-button:hover:not(:disabled) {
                    background: #000000;
                }

                .open-button:disabled {
                    opacity: 0.5;
                    cursor: not-allowed;
                }

                .open-button span {
                    font-size: 17px;
                }


                /* Empty */

                .empty-state {
                    background: #ffffff;
                    border: 1px dashed #dbe3ed;
                    border-radius: 16px;
                    padding: 60px 20px;
                    text-align: center;
                }

                .empty-icon {
                    width: 64px;
                    height: 64px;
                    margin: 0 auto 14px;
                    border-radius: 18px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 28px;
                }

                .empty-state h2 {
                    margin: 0;
                    font-size: 18px;
                    font-weight: 900;
                    color: #334155;
                }

                .empty-state p {
                    margin: 8px 0 0;
                    color: #64748b;
                    font-size: 13px;
                }

                .clear-button {
                    margin-top: 16px;
                    border: 1px solid #dbe3ed;
                    border-radius: 9px;
                    background: #ffffff;
                    color: #475569;
                    padding: 10px 16px;
                    cursor: pointer;
                    font-family: inherit;
                    font-size: 13px;
                    font-weight: 800;
                }


                /* Focus */

                .designer-dashboard button:focus-visible,
                .designer-dashboard select:focus-visible {
                    outline: 2px solid #2563eb;
                    outline-offset: 2px;
                }

                .search-box:focus-within {
                    border-color: #94a3b8;
                    box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.15);
                }


                /* Responsive */

                @media (max-width: 1200px) {
                    .projects-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }

                    .stats-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 800px) {
                    .projects-container {
                        width: calc(100% - 24px);
                        padding-top: 95px;
                    }

                    .page-header {
                        flex-direction: column;
                        align-items: flex-start;
                    }

                    .toolbar {
                        flex-direction: column;
                    }

                    .toolbar select {
                        width: 100%;
                    }
                }

                @media (max-width: 600px) {
                    .projects-grid {
                        grid-template-columns: 1fr;
                    }

                    .page-header h1 {
                        font-size: 25px;
                    }
                }

            `}</style>

        </div>
    );
}