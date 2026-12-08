// frontend/src/pages/Designer/DesignerDashboard.jsx

import React, {
    useCallback,
    useEffect,
    useMemo,
    useState
} from 'react';

import {
    useNavigate
} from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

import {
    getMyProjects
} from '../../services/designerService';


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

function getStatusLabel(status) {
    switch (status) {
        case 'completed':
        case 'complete':
        case 'done':
            return 'مكتملة';

        case 'in-progress':
        case 'in_progress':
        case 'progress':
            return 'جاري التجهيز';

        case 'pending':
            return 'معلقة';

        default:
            return status || 'غير محددة';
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

function getAssignmentType(project) {
    const assignedDesignerId =
        project?.assignedDesignerId ||
        getId(project?.assignedDesigner);

    const assignedPresenterId =
        project?.assignedPresenterId ||
        getId(project?.assignedPresenter);

    if (
        assignedDesignerId &&
        assignedPresenterId &&
        assignedDesignerId === assignedPresenterId
    ) {
        return 'main-and-presentation';
    }

    if (assignedDesignerId) {
        return 'main';
    }

    if (assignedPresenterId) {
        return 'presentation';
    }

    return 'assigned';
}

function getAssignmentLabel(project) {
    switch (getAssignmentType(project)) {
        case 'main':
            return 'Designer';

        case 'presentation':
            return 'Presentation Designer';

        case 'main-and-presentation':
            return 'Designer والعرض';

        default:
            return 'مشروع متعيّن';
    }
}

function formatDate(dateValue) {
    if (!dateValue) {
        return 'غير محدد';
    }

    const date = new Date(dateValue);

    if (Number.isNaN(date.getTime())) {
        return String(dateValue);
    }

    return date.toLocaleDateString(
        'ar-EG',
        {
            year: 'numeric',
            month: 'long',
            day: 'numeric'
        }
    );
}

function isCompletedStatus(status) {
    return [
        'completed',
        'complete',
        'done'
    ].includes(status);
}


/* =========================================================
   Component
========================================================= */

export default function DesignerDashboard() {
    const navigate = useNavigate();

    const [user, setUser] = useState(null);
    const [projects, setProjects] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [projectFilter, setProjectFilter] = useState('all');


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
       Load Projects
    ===================================================== */

    const loadDashboard = useCallback(async () => {
        try {
            setLoading(true);
            setError('');

            const currentUser = verifyUser();

            if (!currentUser) {
                return;
            }

            const data = await getMyProjects();

            setProjects(Array.isArray(data) ? data : []);
        } catch (err) {
            console.error('Designer Dashboard Error:', err);

            if (err?.status === 401 || err?.status === 403) {
                navigate('/login', { replace: true });
                return;
            }

            setError(
                err?.message ||
                'حدث خطأ أثناء تحميل المشاريع.'
            );
        } finally {
            setLoading(false);
        }
    }, [navigate, verifyUser]);


    useEffect(() => {
        loadDashboard();
    }, [loadDashboard]);


    /* =====================================================
       Search / Filtering
    ===================================================== */

    const filteredProjects = useMemo(() => {
        const search = searchTerm.trim().toLowerCase();

        return projects.filter((project) => {
            const projectName =
                getProjectName(project).toLowerCase();

            const brief = (
                project?.brief ||
                project?.description ||
                ''
            ).toLowerCase();

            const matchesSearch =
                !search ||
                projectName.includes(search) ||
                brief.includes(search);

            const assignmentType = getAssignmentType(project);

            const matchesFilter =
                projectFilter === 'all' ||
                (projectFilter === 'main' &&
                    assignmentType === 'main') ||
                (projectFilter === 'presentation' &&
                    assignmentType === 'presentation') ||
                (projectFilter === 'both' &&
                    assignmentType === 'main-and-presentation') ||
                (projectFilter === 'completed' &&
                    isCompletedStatus(project?.status)) ||
                (projectFilter === 'active' &&
                    !isCompletedStatus(project?.status));

            return matchesSearch && matchesFilter;
        });
    }, [projects, searchTerm, projectFilter]);


    /* =====================================================
       Navigation
    ===================================================== */

    const openProject = (projectId) => {
        if (!projectId) {
            return;
        }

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
       Loading
    ===================================================== */

    if (loading) {
        return (
            <Loading
                fullScreen
                message="Designer..."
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


            <main className="dashboard-container">

                {/* Refresh */}

                <div className="top-actions">
                    <button
                        type="button"
                        className="refresh-btn"
                        onClick={loadDashboard}
                    >
                        تحديث البيانات
                    </button>
                </div>


                {/* Error */}

                {error && (
                    <div className="error-box">
                        <div>
                            <strong>حدث خطأ</strong>
                            <p>{error}</p>
                        </div>

                        <button
                            type="button"
                            onClick={loadDashboard}
                        >
                            إعادة المحاولة
                        </button>
                    </div>
                )}


                {/* Projects */}

                <section className="content-section">

                    <div className="section-header">
                        <h2>مشاريعي</h2>

                        <span className="section-count">
                            {filteredProjects.length}
                        </span>
                    </div>


                    <div className="toolbar">

                        <div className="search-box">
                            <span>🔎</span>

                            <input
                                type="text"
                                placeholder="ابحث عن مشروع..."
                                value={searchTerm}
                                onChange={(event) =>
                                    setSearchTerm(event.target.value)
                                }
                            />
                        </div>


                        <select
                            value={projectFilter}
                            onChange={(event) =>
                                setProjectFilter(event.target.value)
                            }
                        >
                            <option value="all">كل المشاريع</option>
                            <option value="main">مشاريع التصميم</option>
                            <option value="presentation">مشاريع العروض</option>
                            <option value="both">تصميم + عرض</option>
                            <option value="active">المشاريع النشطة</option>
                            <option value="completed">المشاريع المكتملة</option>
                        </select>

                    </div>


                    {filteredProjects.length === 0 ? (
                        <div className="empty-state">

                            <div className="empty-icon">🎨</div>

                            <h3>لا توجد مشاريع متاحة</h3>

                            <p>
                                لا يوجد حاليًا أي مشروع متعيّن عليك.
                            </p>

                            <small>
                                عندما يقوم الـ Coordinator بتعيينك على
                                مشروع، سيظهر هنا تلقائيًا.
                            </small>

                        </div>
                    ) : (
                        <div className="projects-grid">

                            {filteredProjects.map((project) => {
                                const projectId = getId(project);

                                return (
                                    <article
                                        className="project-card"
                                        key={projectId}
                                        onClick={() =>
                                            openProject(projectId)
                                        }
                                    >

                                        <div className="project-card-top">

                                            <div className="project-folder">
                                                📁
                                            </div>

                                            <span
                                                className={`status-badge ${getStatusClass(
                                                    project?.status
                                                )}`}
                                            >
                                                {getStatusLabel(
                                                    project?.status
                                                )}
                                            </span>

                                        </div>


                                        <h3>
                                            {getProjectName(project)}
                                        </h3>


                                        <div className="assignment-badge">
                                            🎨 {getAssignmentLabel(project)}
                                        </div>


                                        <p className="project-brief">
                                            {project?.brief ||
                                                project?.description ||
                                                'لا يوجد وصف للمشروع.'}
                                        </p>


                                        <div className="project-meta">

                                            <div>
                                                <span>البداية</span>
                                                <strong>
                                                    {formatDate(
                                                        project?.startDate
                                                    )}
                                                </strong>
                                            </div>

                                            <div>
                                                <span>الموعد النهائي</span>
                                                <strong>
                                                    {formatDate(
                                                        project?.deadline
                                                    )}
                                                </strong>
                                            </div>

                                        </div>


                                        <div className="project-card-footer">
                                            <span>فتح تفاصيل المشروع</span>
                                            <span className="arrow">←</span>
                                        </div>

                                    </article>
                                );
                            })}

                        </div>
                    )}

                </section>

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

                .dashboard-container {
                    width: min(1440px, calc(100% - 48px));
                    margin: 0 auto;
                    padding: 110px 0 50px;
                }


                /* Refresh (right side in RTL) */

                .top-actions {
                    display: flex;
                    justify-content: flex-start;
                    margin-bottom: 20px;
                }

                .refresh-btn {
                    border: 1px solid #e2e8f0;
                    cursor: pointer;
                    border-radius: 10px;
                    padding: 11px 16px;
                    font-size: 13px;
                    font-weight: 800;
                    background: #ffffff;
                    color: #334155;
                    transition: 0.2s;
                }

                .refresh-btn:hover {
                    background: #f8fafc;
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
                    margin-bottom: 24px;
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
                    color: white;
                    border-radius: 8px;
                    padding: 9px 14px;
                    cursor: pointer;
                    font-weight: 700;
                }


                /* Content */

                .content-section {
                    background: #ffffff;
                    border: 1px solid #e8edf4;
                    border-radius: 20px;
                    padding: 24px;
                    box-shadow: 0 8px 28px rgba(15, 23, 42, 0.035);
                }

                .section-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 20px;
                    margin-bottom: 20px;
                }

                .section-header h2 {
                    margin: 0;
                    font-size: 21px;
                    font-weight: 900;
                }

                .section-count {
                    min-width: 34px;
                    height: 34px;
                    padding: 0 10px;
                    border-radius: 10px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 13px;
                    font-weight: 900;
                }


                /* Toolbar */

                .toolbar {
                    display: flex;
                    gap: 12px;
                    margin-bottom: 20px;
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

                .search-box span {
                    font-size: 15px;
                }

                .search-box input {
                    width: 100%;
                    border: 0;
                    outline: 0;
                    font-size: 13px;
                    background: transparent;
                    direction: rtl;
                }

                .toolbar select {
                    width: 190px;
                    border: 1px solid #e2e8f0;
                    border-radius: 10px;
                    background: #ffffff;
                    padding: 0 12px;
                    font-size: 13px;
                    outline: 0;
                    color: #334155;
                }


                /* Projects */

                .projects-grid {
                    display: grid;
                    grid-template-columns: repeat(3, minmax(0, 1fr));
                    gap: 16px;
                }

                .project-card {
                    border: 1px solid #e8edf4;
                    border-radius: 16px;
                    padding: 18px;
                    cursor: pointer;
                    transition:
                        transform 0.2s,
                        box-shadow 0.2s,
                        border-color 0.2s;
                    background: #ffffff;
                }

                .project-card:hover {
                    transform: translateY(-3px);
                    border-color: #cbd5e1;
                    box-shadow: 0 14px 30px rgba(15, 23, 42, 0.08);
                }

                .project-card-top {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    margin-bottom: 16px;
                }

                .project-folder {
                    width: 42px;
                    height: 42px;
                    border-radius: 12px;
                    background: #f8fafc;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 20px;
                }

                .project-card h3 {
                    margin: 0 0 10px;
                    font-size: 17px;
                    font-weight: 900;
                    color: #111827;
                }

                .assignment-badge {
                    display: inline-flex;
                    align-items: center;
                    gap: 5px;
                    background: #f1f5f9;
                    color: #475569;
                    border-radius: 8px;
                    padding: 5px 8px;
                    font-size: 11px;
                    font-weight: 800;
                    margin-bottom: 12px;
                }

                .project-brief {
                    color: #64748b;
                    font-size: 13px;
                    line-height: 1.8;
                    min-height: 46px;
                    margin: 0 0 15px;
                    display: -webkit-box;
                    -webkit-line-clamp: 2;
                    -webkit-box-orient: vertical;
                    overflow: hidden;
                }

                .project-meta {
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 10px;
                    border-top: 1px solid #eef2f7;
                    padding-top: 14px;
                }

                .project-meta span {
                    display: block;
                    font-size: 10px;
                    color: #94a3b8;
                    margin-bottom: 4px;
                }

                .project-meta strong {
                    display: block;
                    font-size: 11px;
                    color: #334155;
                }

                .project-card-footer {
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    margin-top: 15px;
                    padding-top: 13px;
                    border-top: 1px solid #eef2f7;
                    color: #64748b;
                    font-size: 11px;
                    font-weight: 800;
                }

                .arrow {
                    font-size: 17px;
                    color: #475569;
                }


                /* Status */

                .status-badge {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 999px;
                    padding: 5px 9px;
                    font-size: 10px;
                    font-weight: 900;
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


                /* Empty */

                .empty-state {
                    text-align: center;
                    padding: 55px 20px;
                    border: 1px dashed #dbe3ed;
                    border-radius: 14px;
                    background: #fafbfd;
                }

                .empty-icon {
                    width: 60px;
                    height: 60px;
                    margin: 0 auto 14px;
                    border-radius: 18px;
                    background: #f1f5f9;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 27px;
                }

                .empty-state h3 {
                    margin: 0;
                    font-size: 17px;
                    font-weight: 900;
                }

                .empty-state p {
                    margin: 8px 0;
                    color: #64748b;
                    font-size: 13px;
                }

                .empty-state small {
                    color: #94a3b8;
                    font-size: 11px;
                }


                /* Responsive */

                @media (max-width: 1200px) {
                    .projects-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 800px) {
                    .dashboard-container {
                        width: calc(100% - 24px);
                        padding-top: 95px;
                    }

                    .projects-grid {
                        grid-template-columns: 1fr;
                    }

                    .toolbar {
                        flex-direction: column;
                    }

                    .toolbar select {
                        width: 100%;
                        height: 44px;
                    }
                }

                @media (max-width: 520px) {
                    .content-section {
                        padding: 16px;
                    }

                    .project-meta {
                        grid-template-columns: 1fr;
                    }
                }

            `}</style>

        </div>
    );
}