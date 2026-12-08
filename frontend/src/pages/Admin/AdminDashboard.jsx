import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getDashboardStats,
    getUsers,
    getPendingUsers,
    getProjects
} from '../../services/adminService';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

/* =========================================================
   Helpers
========================================================= */

const COMPLETED_STATUSES = ['completed', 'complete', 'done'];
const IN_PROGRESS_STATUSES = ['in-progress', 'in_progress', 'progress'];

const isCompletedStatus = (status) =>
    COMPLETED_STATUSES.includes(status);

const isInProgressStatus = (status) =>
    IN_PROGRESS_STATUSES.includes(status);

const getProjectId = (project) =>
    project?._id || project?.id || project?.mongoId || '';

const getProjectName = (project) =>
    project?.projectName ||
    project?.name ||
    project?.title ||
    'مشروع بدون اسم';

const getProjectDescription = (project) =>
    project?.brief ||
    project?.description ||
    project?.briefName ||
    'لا يوجد وصف للمشروع.';

const getCheckpointProgress = (project) => {
    const checkpoints = Array.isArray(project?.checkpoints)
        ? project.checkpoints
        : [];

    if (checkpoints.length === 0) {
        return 0;
    }

    const completed = checkpoints.filter(
        (checkpoint) =>
            checkpoint?.status === 'approved' ||
            Boolean(checkpoint?.isCompleted)
    ).length;

    return Math.round((completed / checkpoints.length) * 100);
};

const isOverdue = (project) => {
    if (!project?.deadline || isCompletedStatus(project?.status)) {
        return false;
    }

    const deadline = new Date(project.deadline);

    return (
        !Number.isNaN(deadline.getTime()) &&
        deadline.getTime() < Date.now()
    );
};

const AdminDashboard = () => {
    const navigate = useNavigate();

    const [user, setUser] = useState(null);

    const [stats, setStats] = useState({
        users: 0,
        projects: 0,
        completedProjects: 0,
        inProgressProjects: 0,
        pendingUsers: 0
    });

    const [projects, setProjects] = useState([]);
    const [recentUsers, setRecentUsers] = useState([]);

    const [search, setSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');

    /* =========================================================
       Current User
    ========================================================= */

    useEffect(() => {
        const currentUser = getCurrentUser();

        if (!currentUser || currentUser.role !== 'admin') {
            navigate('/login', {
                replace: true
            });

            return;
        }

        setUser(currentUser);
    }, [navigate]);

    /* =========================================================
       Response Helpers
    ========================================================= */

    const getArray = (response, keys = []) => {
        if (Array.isArray(response)) {
            return response;
        }

        for (const key of keys) {
            if (Array.isArray(response?.[key])) {
                return response[key];
            }
        }

        return [];
    };

    const getObject = (response) => {
        if (!response || typeof response !== 'object') {
            return {};
        }

        if (
            response.data &&
            typeof response.data === 'object' &&
            !Array.isArray(response.data)
        ) {
            return response.data;
        }

        return response;
    };

    /* =========================================================
       Load Dashboard
    ========================================================= */

    const loadDashboard = useCallback(
        async (showFullLoader = false) => {
            try {
                if (showFullLoader) {
                    setLoading(true);
                } else {
                    setRefreshing(true);
                }

                setError('');

                const [
                    dashboardResponse,
                    usersResponse,
                    pendingUsersResponse,
                    projectsResponse
                ] = await Promise.all([
                    getDashboardStats().catch(() => null),
                    getUsers().catch(() => []),
                    getPendingUsers().catch(() => []),
                    getProjects().catch(() => [])
                ]);

                const dashboardData = getObject(dashboardResponse);

                const users = getArray(usersResponse, ['users', 'data']);

                const pendingUsers = getArray(
                    pendingUsersResponse,
                    ['users', 'pendingUsers', 'data']
                );

                const allProjects = getArray(
                    projectsResponse,
                    ['projects', 'data']
                );

                /*
                 * أرقام المشاريع بتتحسب من نفس القائمة اللي
                 * بتتعرض في الكروت، عشان الأرقام والكروت دايمًا متطابقة.
                 */
                setStats({
                    users:
                        dashboardData.users ??
                        dashboardData.totalUsers ??
                        users.length,

                    projects: allProjects.length,

                    completedProjects: allProjects.filter((project) =>
                        isCompletedStatus(project?.status)
                    ).length,

                    inProgressProjects: allProjects.filter((project) =>
                        isInProgressStatus(project?.status)
                    ).length,

                    pendingUsers:
                        dashboardData.pendingUsers ??
                        dashboardData.pending ??
                        pendingUsers.length
                });

                const sortedProjects = [...allProjects].sort(
                    (a, b) =>
                        new Date(b?.createdAt || 0) -
                        new Date(a?.createdAt || 0)
                );

                const sortedUsers = [...users]
                    .sort(
                        (a, b) =>
                            new Date(b?.createdAt || 0) -
                            new Date(a?.createdAt || 0)
                    )
                    .slice(0, 5);

                setProjects(sortedProjects);
                setRecentUsers(sortedUsers);
            } catch (err) {
                console.error('❌ Admin Dashboard Error:', err);

                setError(
                    err?.message ||
                    'حدث خطأ أثناء تحميل لوحة تحكم الأدمن.'
                );
            } finally {
                setLoading(false);
                setRefreshing(false);
            }
        },
        []
    );

    useEffect(() => {
        if (!user) {
            return;
        }

        loadDashboard(true);
    }, [user, loadDashboard]);

    /* =========================================================
       Filter Projects
    ========================================================= */

    const filteredProjects = useMemo(() => {
        const query = search.trim().toLowerCase();

        return projects.filter((project) => {
            const status = project?.status;

            const matchesSearch =
                !query ||
                getProjectName(project).toLowerCase().includes(query) ||
                getProjectDescription(project)
                    .toLowerCase()
                    .includes(query);

            const matchesStatus =
                statusFilter === 'all' ||
                (statusFilter === 'completed' &&
                    isCompletedStatus(status)) ||
                (statusFilter === 'in-progress' &&
                    isInProgressStatus(status)) ||
                (statusFilter === 'pending' &&
                    status === 'pending');

            return matchesSearch && matchesStatus;
        });
    }, [projects, search, statusFilter]);

    /* =========================================================
       Logout
    ========================================================= */

    const handleLogout = async () => {
        try {
            await logoutUser();
        } catch (err) {
            console.error('❌ Logout Error:', err);
        } finally {
            navigate('/login', {
                replace: true
            });
        }
    };

    /* =========================================================
       Formatting
    ========================================================= */

    const formatDate = (dateValue) => {
        if (!dateValue) {
            return 'غير محدد';
        }

        const date = new Date(dateValue);

        if (Number.isNaN(date.getTime())) {
            return 'غير محدد';
        }

        return date.toLocaleDateString('ar-EG', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    };

    const getRoleLabel = (role) => {
        switch (role) {
            case 'admin':
                return 'Admin';

            case 'manager':
                return 'Manager';

            case 'account_manager':
                return 'Account Manager';

            case 'coordinator':
                return 'Coordinator';

            case 'designer':
                return 'Designer';

            default:
                return role || 'غير محدد';
        }
    };

    const getStatusLabel = (status) => {
        if (isCompletedStatus(status)) {
            return 'مكتمل';
        }

        if (isInProgressStatus(status)) {
            return 'جاري التجهيز';
        }

        if (status === 'pending') {
            return 'معلق';
        }

        return status || 'غير محدد';
    };

    const getStatusClass = (status) => {
        if (isCompletedStatus(status)) {
            return 'status-completed';
        }

        if (isInProgressStatus(status)) {
            return 'status-progress';
        }

        if (status === 'pending') {
            return 'status-pending';
        }

        return 'status-default';
    };

    const getUserName = (item) =>
        item?.name ||
        item?.displayName ||
        item?.email ||
        'مستخدم';

    /* =========================================================
       Loading
    ========================================================= */

    if (!user || loading) {
        return (
            <Loading
                fullScreen
                message="Admin Dashboard..."
            />
        );
    }

    return (
        <div className="admin-dashboard">

            <Navbar
                user={user}
                onLogout={handleLogout}
            />

            <main className="dashboard-content">

                {/* =================================================
                    Header
                ================================================= */}

                <section className="dashboard-header">

                    <div>
                        <span className="eyebrow">
                            ADMIN CONTROL CENTER
                        </span>

                        <h1>
                            لوحة تحكم الأدمن
                        </h1>

                        <p>
                            إدارة المستخدمين والمشاريع
                            في نظام OSTUDIO.
                        </p>
                    </div>

                    <div className="header-actions">

                        <button
                            type="button"
                            className="refresh-button"
                            onClick={() => loadDashboard(false)}
                            disabled={refreshing}
                        >
                            {refreshing
                                ? 'جاري التحديث...'
                                : 'تحديث'}
                        </button>

                    </div>

                </section>

                {/* =================================================
                    Error
                ================================================= */}

                {error && (
                    <div className="error-box">

                        <span>⚠️</span>

                        <span>{error}</span>

                        <button
                            type="button"
                            onClick={() => setError('')}
                        >
                            ×
                        </button>

                    </div>
                )}

                {/* =================================================
                    Main Statistics
                ================================================= */}

                <section className="stats-grid">

                    <div className="stat-card">

                        <div className="stat-card-top">
                            <span className="stat-icon">👥</span>
                            <span className="stat-title">المستخدمين</span>
                        </div>

                        <strong>{stats.users}</strong>

                        <small>إجمالي الحسابات</small>

                    </div>

                    <div className="stat-card">

                        <div className="stat-card-top">
                            <span className="stat-icon">📁</span>
                            <span className="stat-title">المشاريع</span>
                        </div>

                        <strong>{stats.projects}</strong>

                        <small>إجمالي المشاريع</small>

                    </div>

                    <div className="stat-card">

                        <div className="stat-card-top">
                            <span className="stat-icon">✓</span>
                            <span className="stat-title">المشاريع المكتملة</span>
                        </div>

                        <strong>{stats.completedProjects}</strong>

                        <small>مشاريع مكتملة</small>

                    </div>

                    <div className="stat-card">

                        <div className="stat-card-top">
                            <span className="stat-icon">🔄</span>
                            <span className="stat-title">مشاريع جاري التجهيز</span>
                        </div>

                        <strong>{stats.inProgressProjects}</strong>

                        <small>مشاريع جارية</small>

                    </div>

                </section>

                {/* =================================================
                    Pending Alert
                ================================================= */}

                {stats.pendingUsers > 0 && (
                    <section className="pending-alert">

                        <div className="pending-alert-icon">
                            ⏳
                        </div>

                        <div className="pending-alert-content">

                            <strong>
                                يوجد {stats.pendingUsers}
                                {' '}
                                طلب اكونت معلق
                            </strong>

                            <span>
                                يوجد مستخدمون في انتظار
                                مراجعة الأدمن والموافقة عليهم.
                            </span>

                        </div>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/users')}
                        >
                            مراجعة الطلبات
                            <span>←</span>
                        </button>

                    </section>
                )}

                {/* =================================================
                    Quick Actions
                ================================================= */}

                <section className="section">

                    <div className="section-heading">

                        <div>
                            <span className="section-label">
                                CONTROL
                            </span>

                            <h2>
                                الإدارة السريعة
                            </h2>
                        </div>

                    </div>

                    <div className="quick-actions">

                        <button
                            type="button"
                            onClick={() => navigate('/admin/users')}
                        >
                            <span>👥</span>

                            <div>
                                <strong>إدارة المستخدمين</strong>
                                <small>الحسابات والأدوار والحالات</small>
                            </div>

                            <b>←</b>
                        </button>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/projects')}
                        >
                            <span>📁</span>

                            <div>
                                <strong>إدارة المشاريع</strong>
                                <small>عرض وتعديل المشاريع</small>
                            </div>

                            <b>←</b>
                        </button>

                    </div>

                </section>

                {/* =================================================
                    All Projects
                ================================================= */}

                <section className="panel projects-panel">

                    <div className="panel-header">

                        <div>
                            <span className="section-label">
                                PROJECTS
                            </span>

                            <h2>
                                كل المشاريع
                            </h2>

                            <p className="panel-subtitle">
                                أي مشروع يتم إنشاؤه في النظام
                                يظهر هنا تلقائيًا.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/projects')}
                        >
                            عرض الكل ←
                        </button>

                    </div>

                    <div className="filters-panel">

                        <div className="search-box">

                            <span>🔎</span>

                            <input
                                type="text"
                                placeholder="ابحث عن مشروع..."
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
                            <option value="pending">معلقة</option>
                            <option value="completed">مكتملة</option>
                        </select>

                    </div>

                    {filteredProjects.length === 0 ? (

                        <div className="empty-state">

                            <div className="empty-icon">
                                📁
                            </div>

                            <h3>
                                لا توجد مشاريع
                            </h3>

                            <p>
                                {projects.length === 0
                                    ? 'لم يتم إنشاء أي مشروع في النظام حتى الآن.'
                                    : 'لا توجد مشاريع تطابق البحث أو الفلتر الحالي.'}
                            </p>

                            {projects.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSearch('');
                                        setStatusFilter('all');
                                    }}
                                >
                                    عرض كل المشاريع
                                </button>
                            )}

                        </div>

                    ) : (

                        <div className="projects-grid">

                            {filteredProjects.map((project) => {
                                const id = getProjectId(project);
                                const progress = getCheckpointProgress(project);
                                const overdue = isOverdue(project);

                                return (
                                    <article
                                        key={id || getProjectName(project)}
                                        className="project-card"
                                        onClick={() => {
                                            if (id) {
                                                navigate(`/admin/projects/${id}`);
                                            }
                                        }}
                                    >

                                        <div className="card-top">

                                            <div className="project-icon">
                                                📁
                                            </div>

                                            <span
                                                className={`status-badge ${getStatusClass(
                                                    project?.status
                                                )}`}
                                            >
                                                {getStatusLabel(project?.status)}
                                            </span>

                                        </div>

                                        <h3>
                                            {getProjectName(project)}
                                        </h3>

                                        <p className="project-description">
                                            {getProjectDescription(project)}
                                        </p>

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
                                                    style={{
                                                        width: `${progress}%`
                                                    }}
                                                />
                                            </div>

                                        </div>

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

                {/* =================================================
                    Recent Users
                ================================================= */}

                <section className="panel">

                    <div className="panel-header">

                        <div>
                            <span className="section-label">
                                USERS
                            </span>

                            <h2>
                                أحدث المستخدمين
                            </h2>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigate('/admin/users')}
                        >
                            عرض الكل
                        </button>

                    </div>

                    {recentUsers.length === 0 ? (

                        <div className="panel-empty">
                            لا يوجد مستخدمون.
                        </div>

                    ) : (

                        <div className="list">

                            {recentUsers.map((item) => {
                                const id =
                                    item?._id ||
                                    item?.id ||
                                    item?.firebaseUid ||
                                    item?.email;

                                return (
                                    <div
                                        className="list-item"
                                        key={id}
                                    >

                                        <div className="avatar">
                                            {getUserName(item)
                                                .charAt(0)
                                                .toUpperCase()}
                                        </div>

                                        <div className="list-main">

                                            <strong>
                                                {getUserName(item)}
                                            </strong>

                                            <span>
                                                {item?.email || 'بدون بريد'}
                                            </span>

                                        </div>

                                        <div className="list-meta">

                                            <span className="role-badge">
                                                {getRoleLabel(item?.role)}
                                            </span>

                                            <small>
                                                {formatDate(item?.createdAt)}
                                            </small>

                                        </div>

                                    </div>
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

                .admin-dashboard {
                    min-height: 100vh;
                    background: #f7f7f8;
                    color: #111827;
                    direction: rtl;
                }

                .dashboard-content {
                    width: min(1450px, calc(100% - 48px));
                    margin: 0 auto;
                    padding: 40px 0 70px;
                }

                /* ---------- Header ---------- */

                .dashboard-header {
                    display: flex;
                    align-items: flex-end;
                    justify-content: space-between;
                    gap: 25px;
                    margin-bottom: 30px;
                }

                .eyebrow {
                    display: inline-block;
                    margin-bottom: 8px;
                    color: #9ca3af;
                    font-size: 10px;
                    font-weight: 800;
                    letter-spacing: 1.8px;
                    direction: ltr;
                }

                .dashboard-header h1 {
                    margin: 0;
                    color: #111827;
                    font-size: clamp(28px, 4vw, 40px);
                    font-weight: 800;
                    letter-spacing: -1px;
                }

                .dashboard-header p {
                    margin: 9px 0 0;
                    color: #6b7280;
                    font-size: 13px;
                }

                .header-actions {
                    display: flex;
                    align-items: center;
                    gap: 10px;
                }

                .refresh-button {
                    min-height: 42px;
                    padding: 0 16px;
                    border: 1px solid #e5e7eb;
                    border-radius: 8px;
                    background: #ffffff;
                    color: #111827;
                    font-family: inherit;
                    font-size: 11px;
                    font-weight: 700;
                    cursor: pointer;
                }

                .refresh-button:hover {
                    background: #f9fafb;
                }

                .refresh-button:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                }

                /* ---------- Error ---------- */

                .error-box {
                    margin-bottom: 22px;
                    padding: 13px 16px;
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    border: 1px solid #fecaca;
                    border-radius: 9px;
                    background: #fef2f2;
                    color: #991b1b;
                    font-size: 12px;
                }

                .error-box button {
                    margin-right: auto;
                    border: none;
                    background: transparent;
                    color: #991b1b;
                    font-size: 20px;
                    cursor: pointer;
                }

                /* ---------- Stats ---------- */

                .stats-grid {
                    display: grid;
                    grid-template-columns: repeat(4, 1fr);
                    gap: 15px;
                    margin-bottom: 20px;
                }

                .stat-card {
                    min-height: 145px;
                    padding: 19px;
                    border: 1px solid #e5e7eb;
                    border-radius: 12px;
                    background: #ffffff;
                }

                .stat-card-top {
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    margin-bottom: 18px;
                }

                .stat-icon {
                    width: 36px;
                    height: 36px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 9px;
                    background: #f3f4f6;
                    font-size: 17px;
                }

                .stat-title {
                    color: #6b7280;
                    font-size: 11px;
                    font-weight: 600;
                }

                .stat-card strong {
                    display: block;
                    margin-bottom: 5px;
                    color: #111827;
                    font-size: 29px;
                    line-height: 1;
                }

                .stat-card small {
                    color: #9ca3af;
                    font-size: 10px;
                }

                /* ---------- Pending Alert ---------- */

                .pending-alert {
                    min-height: 78px;
                    margin-bottom: 30px;
                    padding: 14px 17px;
                    display: flex;
                    align-items: center;
                    gap: 13px;
                    border: 1px solid #fde68a;
                    border-radius: 11px;
                    background: #fffbeb;
                }

                .pending-alert-icon {
                    width: 42px;
                    height: 42px;
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 10px;
                    background: #fef3c7;
                    font-size: 19px;
                }

                .pending-alert-content {
                    flex: 1;
                }

                .pending-alert-content strong {
                    display: block;
                    margin-bottom: 4px;
                    color: #92400e;
                    font-size: 12px;
                }

                .pending-alert-content span {
                    color: #a16207;
                    font-size: 10px;
                }

                .pending-alert > button {
                    min-height: 36px;
                    padding: 0 13px;
                    display: flex;
                    align-items: center;
                    gap: 7px;
                    border: 1px solid #fcd34d;
                    border-radius: 7px;
                    background: #ffffff;
                    color: #92400e;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 700;
                    cursor: pointer;
                }

                /* ---------- Sections ---------- */

                .section {
                    margin-bottom: 30px;
                }

                .section-heading {
                    margin-bottom: 14px;
                }

                .section-label {
                    display: block;
                    margin-bottom: 4px;
                    color: #9ca3af;
                    font-size: 9px;
                    font-weight: 800;
                    letter-spacing: 1.4px;
                    direction: ltr;
                }

                .section-heading h2,
                .panel-header h2 {
                    margin: 0;
                    color: #111827;
                    font-size: 18px;
                    font-weight: 800;
                }

                .panel-subtitle {
                    margin: 5px 0 0;
                    color: #9ca3af;
                    font-size: 10px;
                }

                /* ---------- Quick Actions ---------- */

                .quick-actions {
                    display: grid;
                    grid-template-columns: repeat(2, 1fr);
                    gap: 13px;
                }

                .quick-actions button {
                    min-height: 82px;
                    padding: 14px;
                    display: flex;
                    align-items: center;
                    gap: 12px;
                    border: 1px solid #e5e7eb;
                    border-radius: 11px;
                    background: #ffffff;
                    color: #111827;
                    text-align: right;
                    font-family: inherit;
                    cursor: pointer;
                    transition: transform 0.18s ease, box-shadow 0.18s ease;
                }

                .quick-actions button:hover {
                    transform: translateY(-2px);
                    box-shadow: 0 8px 22px rgba(0, 0, 0, 0.06);
                }

                .quick-actions button > span {
                    width: 40px;
                    height: 40px;
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 9px;
                    background: #f3f4f6;
                    font-size: 18px;
                }

                .quick-actions button div {
                    flex: 1;
                }

                .quick-actions button strong {
                    display: block;
                    margin-bottom: 4px;
                    font-size: 12px;
                }

                .quick-actions button small {
                    display: block;
                    color: #9ca3af;
                    font-size: 9px;
                }

                .quick-actions button b {
                    color: #9ca3af;
                    font-size: 17px;
                }

                /* ---------- Panels ---------- */

                .panel {
                    min-width: 0;
                    margin-bottom: 20px;
                    padding: 20px;
                    border: 1px solid #e5e7eb;
                    border-radius: 12px;
                    background: #ffffff;
                }

                .panel-header {
                    display: flex;
                    align-items: flex-start;
                    justify-content: space-between;
                    gap: 15px;
                    margin-bottom: 18px;
                }

                .panel-header > button {
                    border: none;
                    background: transparent;
                    color: #6b7280;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 700;
                    cursor: pointer;
                }

                .panel-header > button:hover {
                    color: #111827;
                }

                .panel-empty {
                    min-height: 140px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    color: #9ca3af;
                    font-size: 11px;
                }

                /* ---------- Filters ---------- */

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

                /* ---------- Projects ---------- */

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

                .card-top {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    gap: 10px;
                    margin-bottom: 14px;
                }

                .project-icon {
                    width: 40px;
                    height: 40px;
                    border-radius: 11px;
                    background: #f8fafc;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    font-size: 19px;
                }

                .status-badge {
                    display: inline-flex;
                    align-items: center;
                    border-radius: 999px;
                    padding: 5px 9px;
                    font-size: 9px;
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

                .project-card h3 {
                    margin: 0 0 7px;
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

                .project-info .overdue-text {
                    color: #be123c;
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

                .card-footer {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    border-top: 1px solid #eef2f7;
                    padding-top: 12px;
                    margin-top: 13px;
                    color: #64748b;
                    font-size: 9px;
                    font-weight: 800;
                }

                .card-footer b {
                    font-size: 16px;
                }

                /* ---------- Empty ---------- */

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

                /* ---------- Users List ---------- */

                .list {
                    display: flex;
                    flex-direction: column;
                    gap: 2px;
                }

                .list-item {
                    min-width: 0;
                    min-height: 65px;
                    padding: 9px 0;
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    border-bottom: 1px solid #f3f4f6;
                }

                .list-item:last-child {
                    border-bottom: none;
                }

                .avatar {
                    width: 38px;
                    height: 38px;
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 9px;
                    background: #f3f4f6;
                    color: #374151;
                    font-size: 12px;
                    font-weight: 800;
                }

                .list-main {
                    min-width: 0;
                    flex: 1;
                }

                .list-main strong {
                    display: block;
                    overflow: hidden;
                    color: #111827;
                    font-size: 11px;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .list-main span {
                    display: block;
                    margin-top: 4px;
                    overflow: hidden;
                    color: #9ca3af;
                    font-size: 9px;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .list-meta {
                    display: flex;
                    align-items: flex-end;
                    flex-direction: column;
                    gap: 5px;
                    flex-shrink: 0;
                }

                .list-meta small {
                    color: #9ca3af;
                    font-size: 8px;
                }

                .role-badge {
                    padding: 4px 7px;
                    border-radius: 999px;
                    background: #f3f4f6;
                    color: #4b5563;
                    font-size: 8px;
                    font-weight: 700;
                    direction: ltr;
                }

                /* ---------- Responsive ---------- */

                @media (max-width: 1200px) {
                    .projects-grid {
                        grid-template-columns: repeat(2, minmax(0, 1fr));
                    }
                }

                @media (max-width: 1100px) {
                    .stats-grid {
                        grid-template-columns: repeat(2, 1fr);
                    }
                }

                @media (max-width: 800px) {
                    .dashboard-content {
                        width: calc(100% - 28px);
                        padding-top: 28px;
                    }

                    .dashboard-header {
                        align-items: flex-start;
                        flex-direction: column;
                    }

                    .header-actions {
                        width: 100%;
                    }

                    .refresh-button {
                        flex: 1;
                    }

                    .quick-actions {
                        grid-template-columns: 1fr;
                    }

                    .filters-panel {
                        flex-direction: column;
                        align-items: stretch;
                    }

                    .filters-panel > select {
                        width: 100%;
                    }

                    .pending-alert {
                        align-items: flex-start;
                        flex-wrap: wrap;
                    }

                    .pending-alert > button {
                        width: 100%;
                        justify-content: center;
                    }
                }

                @media (max-width: 600px) {
                    .projects-grid {
                        grid-template-columns: 1fr;
                    }
                }

                @media (max-width: 550px) {
                    .stats-grid {
                        grid-template-columns: 1fr;
                    }

                    .dashboard-header h1 {
                        font-size: 28px;
                    }
                }

            `}</style>

        </div>
    );
};

export default AdminDashboard;
