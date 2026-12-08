import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import Navbar from '../../components/shared/Navbar';
import Loading from '../../components/shared/Loading';

import {
    getUsers,
    getPendingUsers,
    approveUser,
    rejectUser,
    updateUser,
    updateUserRole,
    activateUser,
    deactivateUser,
    deleteUser
} from '../../services/adminService';

import {
    getCurrentUser,
    logoutUser
} from '../../services/authService';

/* =========================================================
   Constants
========================================================= */

const ROLE_ORDER = {
    admin: 0,
    manager: 1,
    account_manager: 2,
    coordinator: 3,
    designer: 4
};

const ROLE_OPTIONS = [
    { value: 'admin', label: 'Admin' },
    { value: 'manager', label: 'Manager' },
    { value: 'account_manager', label: 'Account Manager' },
    { value: 'coordinator', label: 'Coordinator' },
    { value: 'designer', label: 'Designer' }
];

const isActiveStatus = (status) =>
    status === 'active' || status === 'approved';

const AdminUsers = () => {
    const navigate = useNavigate();

    const [user, setUser] = useState(null);
    const [users, setUsers] = useState([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState('');
    const [modalError, setModalError] = useState('');

    const [searchTerm, setSearchTerm] = useState('');
    const [roleFilter, setRoleFilter] = useState('all');
    const [statusFilter, setStatusFilter] = useState('all');

    const [selectedUser, setSelectedUser] = useState(null);

    const [showEditModal, setShowEditModal] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);

    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [processingId, setProcessingId] = useState(null);

    /* عدد المشاريع المرتبطة بالمستخدم (بيظهر لما الباك يرجع 409) */
    const [linkedProjects, setLinkedProjects] = useState(null);

    /* Pending requests */
    const [pendingTarget, setPendingTarget] = useState(null);
    const [showApproveModal, setShowApproveModal] = useState(false);
    const [showRejectModal, setShowRejectModal] = useState(false);
    const [pendingBusy, setPendingBusy] = useState(false);
    const [pendingModalError, setPendingModalError] = useState('');

    const [editForm, setEditForm] = useState({
        name: '',
        email: '',
        status: 'active',
        role: 'designer'
    });

    /* =========================================================
       Current Admin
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
       Helpers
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

    const getUserId = (item) =>
        item?._id ||
        item?.id ||
        item?.mongoId;

    const getUserName = (item) =>
        item?.name ||
        item?.displayName ||
        item?.email ||
        'مستخدم بدون اسم';

    const getRoleLabel = (role) => {
        const found = ROLE_OPTIONS.find(
            (option) => option.value === role
        );

        return found?.label || role || 'غير محدد';
    };

    const getStatusLabel = (status) => {
        switch (status) {
            case 'active':
                return 'نشط';

            case 'approved':
                return 'مقبول';

            case 'pending':
                return 'معلق';

            case 'inactive':
                return 'معطل';

            case 'rejected':
                return 'مرفوض';

            default:
                return status || 'غير محدد';
        }
    };

    const getRoleClass = (role) => {
        switch (role) {
            case 'admin':
                return 'admin';

            case 'manager':
                return 'manager';

            case 'account_manager':
                return 'account-manager';

            case 'coordinator':
                return 'coordinator';

            case 'designer':
                return 'designer';

            default:
                return 'neutral';
        }
    };

    const getStatusClass = (status) => {
        if (isActiveStatus(status)) {
            return 'active';
        }

        if (status === 'pending') {
            return 'pending';
        }

        return 'inactive';
    };

    const isCurrentAdmin = (item) =>
        String(getUserId(item)) ===
        String(getUserId(user));

    const isPendingItem = (item) =>
        item?.status === 'pending';

    /* =========================================================
       Load Users
    ========================================================= */

    const loadUsers = useCallback(
        async (showLoader = true) => {
            try {
                if (showLoader) {
                    setLoading(true);
                } else {
                    setRefreshing(true);
                }

                setError('');

                const [
                    usersResponse,
                    pendingResponse
                ] = await Promise.all([
                    getUsers(),
                    getPendingUsers().catch(() => [])
                ]);

                const allUsers = getArray(
                    usersResponse,
                    ['users', 'data']
                );

                const pendingUsersList = getArray(
                    pendingResponse,
                    ['users', 'pendingUsers', 'data']
                );

                /*
                 * Merge without duplicating users.
                 * Pending users are included even if the
                 * normal users endpoint does not include them.
                 */
                const map = new Map();

                [
                    ...allUsers,
                    ...pendingUsersList
                ].forEach((item) => {
                    const id =
                        getUserId(item) ||
                        item?.firebaseUid ||
                        item?.email;

                    if (!id) {
                        return;
                    }

                    map.set(String(id), item);
                });

                setUsers(Array.from(map.values()));
            } catch (err) {
                console.error('❌ Admin Users Error:', err);

                setError(
                    err?.message ||
                    'حدث خطأ أثناء تحميل المستخدمين.'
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

        loadUsers(true);
    }, [user, loadUsers]);

    /* =========================================================
       Filter + Sort (المستخدمين - بدون الطلبات المعلقة)
       Order: Admin → Manager → Account Manager
              → Coordinator → Designer
    ========================================================= */

    const filteredUsers = useMemo(() => {
        const normalizedSearch = searchTerm
            .trim()
            .toLowerCase();

        const filtered = users.filter((item) => {
            /* الطلبات المعلقة لها قسم خاص بها */
            if (isPendingItem(item)) {
                return false;
            }

            const name =
                item?.name ||
                item?.displayName ||
                '';

            const email = item?.email || '';

            const role = getRoleLabel(item?.role);

            const searchableText =
                `${name} ${email} ${role}`.toLowerCase();

            const matchesSearch =
                !normalizedSearch ||
                searchableText.includes(normalizedSearch);

            const matchesRole =
                roleFilter === 'all' ||
                item?.role === roleFilter;

            const matchesStatus =
                statusFilter === 'all' ||
                (statusFilter === 'active' &&
                    isActiveStatus(item?.status)) ||
                item?.status === statusFilter;

            return (
                matchesSearch &&
                matchesRole &&
                matchesStatus
            );
        });

        return [...filtered].sort((a, b) => {
            const rankA = ROLE_ORDER[a?.role] ?? 99;
            const rankB = ROLE_ORDER[b?.role] ?? 99;

            if (rankA !== rankB) {
                return rankA - rankB;
            }

            return getUserName(a).localeCompare(
                getUserName(b),
                'ar'
            );
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        users,
        searchTerm,
        roleFilter,
        statusFilter
    ]);

    /* =========================================================
       Pending Requests List
    ========================================================= */

    const pendingRequests = useMemo(() => {
        const normalizedSearch = searchTerm
            .trim()
            .toLowerCase();

        return users
            .filter((item) => isPendingItem(item))
            .filter((item) => {
                const text = `${item?.name || item?.displayName || ''} ${item?.email || ''}`.toLowerCase();

                return (
                    !normalizedSearch ||
                    text.includes(normalizedSearch)
                );
            })
            .sort((a, b) =>
                getUserName(a).localeCompare(
                    getUserName(b),
                    'ar'
                )
            );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [users, searchTerm]);

    /* =========================================================
       Statistics
    ========================================================= */

    const totalUsers = users.length;

    const pendingUsers = users.filter(
        (item) => item?.status === 'pending'
    ).length;

    const activeUsers = users.filter(
        (item) => isActiveStatus(item?.status)
    ).length;

    const managers = users.filter(
        (item) => item?.role === 'manager'
    ).length;

    const accountManagers = users.filter(
        (item) => item?.role === 'account_manager'
    ).length;

    const coordinators = users.filter(
        (item) => item?.role === 'coordinator'
    ).length;

    const designers = users.filter(
        (item) => item?.role === 'designer'
    ).length;

    /* =========================================================
       Edit User
       - name / email  → updateUser
       - role          → updateUserRole
       - status        → activateUser / deactivateUser
       - pending → active → approveUser
    ========================================================= */

    const openEditModal = (item) => {
        setSelectedUser(item);

        setEditForm({
            name:
                item?.name ||
                item?.displayName ||
                '',

            email: item?.email || '',

            status:
                item?.status === 'pending'
                    ? 'pending'
                    : isActiveStatus(item?.status)
                        ? 'active'
                        : 'inactive',

            role: item?.role || 'designer'
        });

        setModalError('');
        setShowEditModal(true);
    };

    const closeEditModal = () => {
        if (saving) {
            return;
        }

        setShowEditModal(false);
        setSelectedUser(null);
        setModalError('');
    };

    const handleEditChange = (event) => {
        const { name, value } = event.target;

        setEditForm((previous) => ({
            ...previous,
            [name]: value
        }));
    };

    const saveUser = async (event) => {
        event.preventDefault();

        if (!selectedUser) {
            return;
        }

        const userId = getUserId(selectedUser);

        if (!userId) {
            setModalError('تعذر تحديد المستخدم.');
            return;
        }

        const originalName =
            selectedUser?.name ||
            selectedUser?.displayName ||
            '';

        const originalEmail = selectedUser?.email || '';
        const originalRole = selectedUser?.role || '';
        const wasPending = selectedUser?.status === 'pending';

        const nameChanged =
            editForm.name.trim() !== originalName;

        const emailChanged =
            editForm.email.trim() !== originalEmail;

        const roleChanged =
            editForm.role !== originalRole;

        try {
            setSaving(true);
            setModalError('');

            let patch = {};

            /* ---------- Pending signup request ---------- */

            if (wasPending) {
                if (nameChanged || emailChanged) {
                    throw new Error(
                        'لا يمكن تعديل الاسم أو البريد لطلب معلق. وافق على الطلب أولاً ثم عدّل البيانات.'
                    );
                }

                if (editForm.status === 'active') {
                    await approveUser(
                        userId,
                        roleChanged ? editForm.role : null
                    );

                    patch = {
                        status: 'active',
                        role: editForm.role
                    };
                } else if (roleChanged) {
                    throw new Error(
                        'غيّر الحالة إلى نشط للموافقة على الطلب مع الدور الجديد.'
                    );
                }
            } else {

                /* ---------- Existing user ---------- */

                if (nameChanged || emailChanged) {
                    await updateUser(userId, {
                        name: editForm.name.trim(),
                        email: editForm.email.trim()
                    });

                    patch.name = editForm.name.trim();
                    patch.email = editForm.email.trim();
                }

                if (roleChanged) {
                    await updateUserRole(userId, editForm.role);

                    patch.role = editForm.role;
                }

                const wasActive = isActiveStatus(selectedUser?.status);

                if (editForm.status === 'active' && !wasActive) {
                    await activateUser(userId);
                    patch.status = 'active';
                }

                if (editForm.status === 'inactive' && wasActive) {
                    await deactivateUser(userId);
                    patch.status = 'inactive';
                }
            }

            setUsers((previous) =>
                previous.map((item) =>
                    getUserId(item) === userId
                        ? { ...item, ...patch }
                        : item
                )
            );

            setShowEditModal(false);
            setSelectedUser(null);
        } catch (err) {
            console.error('❌ Update User Error:', err);

            setModalError(
                err?.message ||
                'حدث خطأ أثناء تحديث المستخدم.'
            );
        } finally {
            setSaving(false);
        }
    };

    /* =========================================================
       Activate / Deactivate
       Deactivated account stays suspended until "تنشيط".
    ========================================================= */

    const handleToggleStatus = async (item) => {
        const userId = getUserId(item);

        if (!userId || isCurrentAdmin(item)) {
            return;
        }

        const active = isActiveStatus(item?.status);

        try {
            setProcessingId(userId);
            setError('');

            if (active) {
                await deactivateUser(userId);
            } else {
                await activateUser(userId);
            }

            setUsers((previous) =>
                previous.map((current) =>
                    getUserId(current) === userId
                        ? {
                            ...current,
                            status: active
                                ? 'inactive'
                                : 'active'
                        }
                        : current
                )
            );
        } catch (err) {
            console.error('❌ Toggle Status Error:', err);

            setError(
                err?.message ||
                (active
                    ? 'حدث خطأ أثناء تعطيل المستخدم.'
                    : 'حدث خطأ أثناء تنشيط المستخدم.')
            );
        } finally {
            setProcessingId(null);
        }
    };

    /* =========================================================
       Delete
    ========================================================= */

    const openDeleteModal = (item) => {
        if (isCurrentAdmin(item)) {
            setError('لا يمكنك حذف حساب الأدمن الحالي.');
            return;
        }

        setSelectedUser(item);
        setModalError('');
        setLinkedProjects(null);
        setShowDeleteModal(true);
    };

    const closeDeleteModal = () => {
        if (deleting) {
            return;
        }

        setShowDeleteModal(false);
        setSelectedUser(null);
        setModalError('');
        setLinkedProjects(null);
    };

    const confirmDelete = async (force = false) => {
        if (!selectedUser) {
            return;
        }

        const userId = getUserId(selectedUser);

        if (!userId) {
            return;
        }

        try {
            setDeleting(true);
            setModalError('');

            if (selectedUser?.status === 'pending') {
                // طلب تسجيل لسه ما اتوافقش عليه
                await rejectUser(userId);
            } else {
                await deleteUser(userId, { force });
            }

            setUsers((previous) =>
                previous.filter(
                    (item) => getUserId(item) !== userId
                )
            );

            setShowDeleteModal(false);
            setSelectedUser(null);
            setLinkedProjects(null);
        } catch (err) {
            console.error('❌ Delete User Error:', err);

            // المستخدم مرتبط بمشاريع: نعرض زر الحذف الإجباري
            if (
                err?.status === 409 &&
                err?.data?.linkedProjects
            ) {
                setLinkedProjects(err.data.linkedProjects);
            }

            setModalError(
                err?.message ||
                'حدث خطأ أثناء حذف المستخدم.'
            );
        } finally {
            setDeleting(false);
        }
    };

    /* =========================================================
       Pending Requests: Approve / Reject
    ========================================================= */

    const openApproveModal = (item) => {
        setPendingTarget(item);
        setPendingModalError('');
        setShowApproveModal(true);
    };

    const closeApproveModal = () => {
        if (pendingBusy) {
            return;
        }

        setShowApproveModal(false);
        setPendingTarget(null);
        setPendingModalError('');
    };

    const confirmApprove = async () => {
        const userId = getUserId(pendingTarget);

        if (!userId) {
            return;
        }

        try {
            setPendingBusy(true);
            setPendingModalError('');

            await approveUser(userId, null);

            setUsers((previous) =>
                previous.map((item) =>
                    getUserId(item) === userId
                        ? { ...item, status: 'active' }
                        : item
                )
            );

            setShowApproveModal(false);
            setPendingTarget(null);
        } catch (err) {
            console.error('❌ Approve Error:', err);

            setPendingModalError(
                err?.message ||
                'حدث خطأ أثناء الموافقة على الطلب.'
            );
        } finally {
            setPendingBusy(false);
        }
    };

    const openRejectModal = (item) => {
        setPendingTarget(item);
        setPendingModalError('');
        setShowRejectModal(true);
    };

    const closeRejectModal = () => {
        if (pendingBusy) {
            return;
        }

        setShowRejectModal(false);
        setPendingTarget(null);
        setPendingModalError('');
    };

    const confirmReject = async () => {
        const userId = getUserId(pendingTarget);

        if (!userId) {
            return;
        }

        try {
            setPendingBusy(true);
            setPendingModalError('');

            await rejectUser(userId);

            setUsers((previous) =>
                previous.filter(
                    (item) => getUserId(item) !== userId
                )
            );

            setShowRejectModal(false);
            setPendingTarget(null);
        } catch (err) {
            console.error('❌ Reject Error:', err);

            setPendingModalError(
                err?.message ||
                'حدث خطأ أثناء حذف الطلب.'
            );
        } finally {
            setPendingBusy(false);
        }
    };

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
       Loading
    ========================================================= */

    if (!user || loading) {
        return (
            <Loading
                fullScreen
                message="جاري تحميل المستخدمين..."
            />
        );
    }

    const editingSelf =
        selectedUser && isCurrentAdmin(selectedUser);

    const editingPending =
        selectedUser?.status === 'pending';

    return (
        <div className="admin-users-page">

            <Navbar
                user={user}
                onLogout={handleLogout}
            />

            <main className="admin-users-content">

                {/* =================================================
                    Header (buttons only)
                ================================================= */}

                <section className="page-header">

                    <div className="header-actions">

                        <button
                            type="button"
                            className="dashboard-button"
                            onClick={() =>
                                navigate('/admin/dashboard')
                            }
                        >
                            لوحة التحكم
                        </button>

                        <button
                            type="button"
                            className="refresh-button"
                            onClick={() => loadUsers(false)}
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
                    Statistics (3 cards)
                ================================================= */}

                <section className="stats">

                    <div className="stat-card">

                        <div className="stat-icon">👥</div>

                        <div>
                            <span>إجمالي المستخدمين</span>
                            <strong>{totalUsers}</strong>
                        </div>

                    </div>

                    <div className="stat-card">

                        <div className="stat-icon">⏳</div>

                        <div>
                            <span>طلبات معلقة</span>
                            <strong>{pendingUsers}</strong>
                        </div>

                    </div>

                    <div className="stat-card">

                        <div className="stat-icon">✓</div>

                        <div>
                            <span>حسابات نشطة</span>
                            <strong>{activeUsers}</strong>
                        </div>

                    </div>

                </section>

                {/* =================================================
                    Role Counts
                ================================================= */}

                <section className="role-summary">

                    <div>
                        <span>عدد الـ Managers</span>
                        <strong>{managers}</strong>
                    </div>

                    <div>
                        <span>عدد الـ Account Managers</span>
                        <strong>{accountManagers}</strong>
                    </div>

                    <div>
                        <span>عدد الـ Coordinators</span>
                        <strong>{coordinators}</strong>
                    </div>

                    <div>
                        <span>عدد الـ Designers</span>
                        <strong>{designers}</strong>
                    </div>

                </section>

                {/* =================================================
                    Filters
                ================================================= */}

                <section className="filters">

                    <div className="search-box">

                        <span>🔎</span>

                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(event) =>
                                setSearchTerm(event.target.value)
                            }
                            placeholder="ابحث بالاسم أو البريد أو الدور..."
                        />

                        {searchTerm && (
                            <button
                                type="button"
                                onClick={() => setSearchTerm('')}
                            >
                                ×
                            </button>
                        )}

                    </div>

                    <select
                        value={roleFilter}
                        onChange={(event) =>
                            setRoleFilter(event.target.value)
                        }
                    >
                        <option value="all">كل الأدوار</option>

                        {ROLE_OPTIONS.map((option) => (
                            <option
                                key={option.value}
                                value={option.value}
                            >
                                {option.label}
                            </option>
                        ))}
                    </select>

                    <select
                        value={statusFilter}
                        onChange={(event) =>
                            setStatusFilter(event.target.value)
                        }
                    >
                        <option value="all">كل الحالات</option>
                        <option value="active">نشط</option>
                        <option value="inactive">معطل</option>
                    </select>

                </section>

                {/* =================================================
                    Users Table
                ================================================= */}

                <section className="users-section">

                    <div className="results-header">

                        <strong>المستخدمين</strong>

                        <span>
                            {filteredUsers.length} نتيجة
                        </span>

                    </div>

                    {filteredUsers.length === 0 ? (

                        <div className="empty-state">

                            <div className="empty-icon">👥</div>

                            <h2>لا يوجد مستخدمون</h2>

                            <p>
                                لا توجد حسابات مطابقة
                                للبحث أو الفلاتر الحالية.
                            </p>

                        </div>

                    ) : (

                        <div className="users-table">

                            <div className="table-row table-head">

                                <span>المستخدم</span>
                                <span>الدور</span>
                                <span>الحالة</span>
                                <span>الإجراءات</span>

                            </div>

                            {filteredUsers.map((item) => {
                                const userId = getUserId(item);

                                const isProcessing =
                                    processingId === userId;

                                const self = isCurrentAdmin(item);

                                const active = isActiveStatus(
                                    item?.status
                                );

                                const pending =
                                    item?.status === 'pending';

                                return (
                                    <div
                                        className="table-row"
                                        key={userId || item?.email}
                                    >

                                        <div className="user-cell">

                                            <div className="avatar">
                                                {getUserName(item)
                                                    .charAt(0)
                                                    .toUpperCase()}
                                            </div>

                                            <div>

                                                <strong>
                                                    {getUserName(item)}
                                                </strong>

                                                <span>
                                                    {item?.email ||
                                                        'بدون بريد'}
                                                </span>

                                            </div>

                                        </div>

                                        <span>
                                            <span
                                                className={`role-badge ${getRoleClass(
                                                    item?.role
                                                )}`}
                                            >
                                                {getRoleLabel(item?.role)}
                                            </span>
                                        </span>

                                        <span>
                                            <span
                                                className={`status-badge ${getStatusClass(
                                                    item?.status
                                                )}`}
                                            >
                                                {getStatusLabel(
                                                    item?.status
                                                )}
                                            </span>
                                        </span>

                                        <div className="actions">

                                            <button
                                                type="button"
                                                className="edit"
                                                onClick={() =>
                                                    openEditModal(item)
                                                }
                                                disabled={isProcessing}
                                            >
                                                تعديل
                                            </button>

                                            {!self && !pending && (
                                                <button
                                                    type="button"
                                                    className={
                                                        active
                                                            ? 'deactivate'
                                                            : 'activate'
                                                    }
                                                    onClick={() =>
                                                        handleToggleStatus(
                                                            item
                                                        )
                                                    }
                                                    disabled={
                                                        isProcessing
                                                    }
                                                >
                                                    {isProcessing
                                                        ? '...'
                                                        : active
                                                            ? 'تعطيل'
                                                            : 'تنشيط'}
                                                </button>
                                            )}

                                            {!self && (
                                                <button
                                                    type="button"
                                                    className="delete"
                                                    onClick={() =>
                                                        openDeleteModal(
                                                            item
                                                        )
                                                    }
                                                    disabled={
                                                        isProcessing
                                                    }
                                                >
                                                    حذف
                                                </button>
                                            )}

                                        </div>

                                    </div>
                                );
                            })}

                        </div>
                    )}

                </section>

                {/* =================================================
                    Pending Requests
                ================================================= */}

                <section className="users-section pending-section">

                    <div className="results-header">

                        <strong>الطلبات المعلقة</strong>

                        <span>
                            {pendingRequests.length} طلب
                        </span>

                    </div>

                    {pendingRequests.length === 0 ? (

                        <div className="empty-state">

                            <div className="empty-icon">⏳</div>

                            <h2>لا توجد طلبات معلقة</h2>

                            <p>
                                كل طلبات التسجيل تمت مراجعتها.
                            </p>

                        </div>

                    ) : (

                        <div className="users-table">

                            <div className="table-row table-head">

                                <span>المستخدم</span>
                                <span>الدور</span>
                                <span>الحالة</span>
                                <span>الإجراءات</span>

                            </div>

                            {pendingRequests.map((item) => (
                                <div
                                    className="table-row"
                                    key={getUserId(item) || item?.email}
                                >

                                    <div className="user-cell">

                                        <div className="avatar">
                                            {getUserName(item)
                                                .charAt(0)
                                                .toUpperCase()}
                                        </div>

                                        <div>

                                            <strong>
                                                {getUserName(item)}
                                            </strong>

                                            <span>
                                                {item?.email ||
                                                    'بدون بريد'}
                                            </span>

                                        </div>

                                    </div>

                                    <span>
                                        <span
                                            className={`role-badge ${getRoleClass(
                                                item?.role
                                            )}`}
                                        >
                                            {getRoleLabel(item?.role)}
                                        </span>
                                    </span>

                                    <span>
                                        <span className="status-badge pending">
                                            {getStatusLabel(
                                                item?.status
                                            )}
                                        </span>
                                    </span>

                                    <div className="actions">

                                        <button
                                            type="button"
                                            className="activate"
                                            onClick={() =>
                                                openApproveModal(item)
                                            }
                                        >
                                            موافقة
                                        </button>

                                        <button
                                            type="button"
                                            className="delete"
                                            onClick={() =>
                                                openRejectModal(item)
                                            }
                                        >
                                            حذف
                                        </button>

                                    </div>

                                </div>
                            ))}

                        </div>
                    )}

                </section>

            </main>

            {/* =====================================================
                Edit Modal
            ===================================================== */}

            {showEditModal && selectedUser && (
                <div
                    className="modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeEditModal();
                        }
                    }}
                >

                    <div className="modal">

                        <div className="modal-header">

                            <div>

                                <span className="eyebrow">
                                    EDIT USER
                                </span>

                                <h2>تعديل المستخدم</h2>

                            </div>

                            <button
                                type="button"
                                onClick={closeEditModal}
                                disabled={saving}
                            >
                                ×
                            </button>

                        </div>

                        {modalError && (
                            <div className="modal-error">
                                ⚠️ {modalError}
                            </div>
                        )}

                        <form onSubmit={saveUser}>

                            <div className="form-grid">

                                <label>

                                    <span>الاسم</span>

                                    <input
                                        name="name"
                                        value={editForm.name}
                                        onChange={handleEditChange}
                                        required
                                    />

                                </label>

                                <label>

                                    <span>البريد الإلكتروني</span>

                                    <input
                                        type="email"
                                        name="email"
                                        value={editForm.email}
                                        onChange={handleEditChange}
                                        required
                                    />

                                </label>

                                <label>

                                    <span>الحالة</span>

                                    <select
                                        name="status"
                                        value={editForm.status}
                                        onChange={handleEditChange}
                                        disabled={editingSelf}
                                    >
                                        {editingPending ? (
                                            <>
                                                <option value="pending">
                                                    معلق
                                                </option>

                                                <option value="active">
                                                    نشط (موافقة)
                                                </option>
                                            </>
                                        ) : (
                                            <>
                                                <option value="active">
                                                    نشط
                                                </option>

                                                <option value="inactive">
                                                    معطل
                                                </option>
                                            </>
                                        )}
                                    </select>

                                </label>

                                <label>

                                    <span>الدور</span>

                                    <select
                                        name="role"
                                        value={editForm.role}
                                        onChange={handleEditChange}
                                        disabled={editingSelf}
                                    >
                                        {ROLE_OPTIONS.map((option) => (
                                            <option
                                                key={option.value}
                                                value={option.value}
                                            >
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>

                                </label>

                            </div>

                            <div className="modal-actions">

                                <button
                                    type="button"
                                    className="cancel-button"
                                    onClick={closeEditModal}
                                    disabled={saving}
                                >
                                    إلغاء
                                </button>

                                <button
                                    type="submit"
                                    className="save-button"
                                    disabled={saving}
                                >
                                    {saving
                                        ? 'جاري الحفظ...'
                                        : 'حفظ التعديلات'}
                                </button>

                            </div>

                        </form>

                    </div>

                </div>
            )}

            {/* =====================================================
                Delete Modal
            ===================================================== */}

            {showDeleteModal && selectedUser && (
                <div
                    className="modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeDeleteModal();
                        }
                    }}
                >

                    <div className="delete-modal">

                        <div className="delete-icon">Done️</div>

                        <h2>هل تريد حذف الحساب نهائيا؟</h2>

                        <strong>
                            {getUserName(selectedUser)}
                        </strong>

                        <p>{selectedUser?.email}</p>

                        {modalError && (
                            <div className="modal-error">
                                ⚠️ {modalError}
                            </div>
                        )}

                        {linkedProjects ? (
                            <div className="force-warning">
                                الحذف الإجباري هيفك ارتباط المستخدم
                                كمصمم / مصمم عرض من المشاريع، لكن
                                المشاريع اللي أنشأها أو كان Coordinator
                                لها هتفضل بمرجع لمستخدم محذوف. الأفضل
                                تنقل ملكيتها لمستخدم تاني الأول.
                            </div>
                        ) : null}

                        <div className="modal-actions center">

                            {linkedProjects ? (
                                <button
                                    type="button"
                                    className="danger-confirm"
                                    onClick={() => confirmDelete(true)}
                                    disabled={deleting}
                                >
                                    {deleting
                                        ? '...'
                                        : `حذف إجباري (${linkedProjects} مشروع)`}
                                </button>
                            ) : (
                                <button
                                    type="button"
                                    className="danger-confirm"
                                    onClick={() => confirmDelete(false)}
                                    disabled={deleting}
                                >
                                    {deleting ? '...' : 'Yes'}
                                </button>
                            )}

                            <button
                                type="button"
                                className="cancel-button"
                                onClick={closeDeleteModal}
                                disabled={deleting}
                            >
                                No
                            </button>

                        </div>

                    </div>

                </div>
            )}

            {/* =====================================================
                Approve Pending Modal
            ===================================================== */}

            {showApproveModal && pendingTarget && (
                <div
                    className="modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeApproveModal();
                        }
                    }}
                >

                    <div className="delete-modal">

                        <div className="delete-icon approve-icon">
                            ✓
                        </div>

                        <h2>
                            هل أنت موافق على دخول{' '}
                            {getUserName(pendingTarget)} على Ostudio؟
                        </h2>

                        <p>{pendingTarget?.email}</p>

                        {pendingModalError && (
                            <div className="modal-error">
                                ⚠️ {pendingModalError}
                            </div>
                        )}

                        <div className="modal-actions center">

                            <button
                                type="button"
                                className="approve-confirm"
                                onClick={confirmApprove}
                                disabled={pendingBusy}
                            >
                                {pendingBusy ? '...' : 'موافقة'}
                            </button>

                            <button
                                type="button"
                                className="cancel-button"
                                onClick={closeApproveModal}
                                disabled={pendingBusy}
                            >
                                إلغاء
                            </button>

                        </div>

                    </div>

                </div>
            )}

            {/* =====================================================
                Reject Pending Modal
            ===================================================== */}

            {showRejectModal && pendingTarget && (
                <div
                    className="modal-overlay"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            closeRejectModal();
                        }
                    }}
                >

                    <div className="delete-modal">

                        <div className="delete-icon">Done️</div>

                        <h2>
                            هل تريد حذف{' '}
                            {getUserName(pendingTarget)} نهائيا؟
                        </h2>

                        <p>{pendingTarget?.email}</p>

                        {pendingModalError && (
                            <div className="modal-error">
                                ⚠️ {pendingModalError}
                            </div>
                        )}

                        <div className="modal-actions center">

                            <button
                                type="button"
                                className="danger-confirm"
                                onClick={confirmReject}
                                disabled={pendingBusy}
                            >
                                {pendingBusy ? '...' : 'حذف'}
                            </button>

                            <button
                                type="button"
                                className="cancel-button"
                                onClick={closeRejectModal}
                                disabled={pendingBusy}
                            >
                                لا
                            </button>

                        </div>

                    </div>

                </div>
            )}

            <style>{`

                * {
                    box-sizing: border-box;
                }

                .admin-users-page {
                    min-height: 100vh;
                    background: #f7f7f8;
                    color: #111827;
                    direction: rtl;
                }

                .admin-users-content {
                    width: min(1500px, calc(100% - 48px));
                    margin: 0 auto;
                    padding: 40px 0 70px;
                }

                .page-header {
                    display: flex;
                    align-items: center;
                    justify-content: flex-start;
                    margin-bottom: 24px;
                }

                .eyebrow {
                    display: inline-block;
                    margin-bottom: 8px;
                    color: #9ca3af;
                    font-size: 10px;
                    font-weight: 800;
                    letter-spacing: 1.7px;
                    direction: ltr;
                }

                .header-actions {
                    display: flex;
                    align-items: center;
                    gap: 8px;
                }

                .dashboard-button,
                .refresh-button {
                    min-height: 41px;
                    padding: 0 14px;
                    border: 1px solid #e5e7eb;
                    border-radius: 8px;
                    background: #ffffff;
                    color: #111827;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 700;
                    cursor: pointer;
                }

                .dashboard-button:hover,
                .refresh-button:hover {
                    background: #f9fafb;
                }

                .refresh-button:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                }

                .error-box {
                    margin-bottom: 20px;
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

                .stats {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 14px;
                    margin-bottom: 14px;
                }

                .stat-card {
                    min-height: 95px;
                    padding: 17px;
                    display: flex;
                    align-items: center;
                    gap: 13px;
                    border: 1px solid #e5e7eb;
                    border-radius: 11px;
                    background: #ffffff;
                }

                .stat-icon {
                    width: 42px;
                    height: 42px;
                    flex-shrink: 0;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 9px;
                    background: #f3f4f6;
                    font-size: 18px;
                }

                .stat-card span {
                    display: block;
                    margin-bottom: 5px;
                    color: #6b7280;
                    font-size: 10px;
                }

                .stat-card strong {
                    display: block;
                    font-size: 25px;
                    line-height: 1;
                }

                .role-summary {
                    display: grid;
                    grid-template-columns: repeat(4, 1fr);
                    gap: 10px;
                    margin-bottom: 20px;
                }

                .role-summary > div {
                    padding: 14px 16px;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    border: 1px solid #e5e7eb;
                    border-radius: 9px;
                    background: #ffffff;
                }

                .role-summary span {
                    color: #6b7280;
                    font-size: 10px;
                }

                .role-summary strong {
                    font-size: 18px;
                }

                .filters {
                    padding: 14px;
                    display: flex;
                    align-items: center;
                    gap: 10px;
                    margin-bottom: 18px;
                    border: 1px solid #e5e7eb;
                    border-radius: 11px;
                    background: #ffffff;
                }

                .search-box {
                    min-width: 260px;
                    flex: 1;
                    height: 40px;
                    display: flex;
                    align-items: center;
                    gap: 8px;
                    padding: 0 11px;
                    border: 1px solid #e5e7eb;
                    border-radius: 8px;
                    background: #ffffff;
                }

                .search-box > span {
                    color: #9ca3af;
                    font-size: 14px;
                }

                .search-box input {
                    width: 100%;
                    border: none;
                    outline: none;
                    background: transparent;
                    color: #111827;
                    font-family: inherit;
                    font-size: 11px;
                }

                .search-box input::placeholder {
                    color: #9ca3af;
                }

                .search-box button {
                    border: none;
                    background: transparent;
                    color: #9ca3af;
                    font-size: 18px;
                    cursor: pointer;
                }

                .filters select {
                    min-width: 155px;
                    height: 40px;
                    padding: 0 10px;
                    border: 1px solid #e5e7eb;
                    border-radius: 8px;
                    outline: none;
                    background: #ffffff;
                    color: #374151;
                    font-family: inherit;
                    font-size: 10px;
                    cursor: pointer;
                }

                .results-header {
                    display: flex;
                    align-items: center;
                    gap: 9px;
                    margin-bottom: 12px;
                }

                .results-header strong {
                    font-size: 15px;
                }

                .results-header span {
                    color: #9ca3af;
                    font-size: 10px;
                }

                .users-table {
                    overflow-x: auto;
                    border: 1px solid #e5e7eb;
                    border-radius: 12px;
                    background: #ffffff;
                }

                .table-row {
                    min-width: 760px;
                    display: grid;
                    grid-template-columns: 1.7fr 1fr 0.8fr 1.5fr;
                    align-items: center;
                    gap: 12px;
                    padding: 13px 16px;
                    border-bottom: 1px solid #f3f4f6;
                    font-size: 10px;
                }

                .table-row:last-child {
                    border-bottom: none;
                }

                .table-head {
                    background: #fafafa;
                    color: #9ca3af;
                    font-size: 9px;
                    font-weight: 700;
                }

                .user-cell {
                    min-width: 0;
                    display: flex;
                    align-items: center;
                    gap: 9px;
                }

                .avatar {
                    width: 37px;
                    height: 37px;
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

                .user-cell > div:last-child {
                    min-width: 0;
                }

                .user-cell strong {
                    display: block;
                    overflow: hidden;
                    color: #111827;
                    font-size: 10px;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .user-cell span {
                    display: block;
                    margin-top: 4px;
                    overflow: hidden;
                    color: #9ca3af;
                    font-size: 8px;
                    text-overflow: ellipsis;
                    white-space: nowrap;
                }

                .role-badge,
                .status-badge {
                    display: inline-block;
                    padding: 5px 8px;
                    border-radius: 999px;
                    font-size: 8px;
                    font-weight: 700;
                }

                .role-badge.admin {
                    background: #f3e8ff;
                    color: #7e22ce;
                }

                .role-badge.manager {
                    background: #eff6ff;
                    color: #1d4ed8;
                }

                .role-badge.account-manager {
                    background: #ecfeff;
                    color: #0e7490;
                }

                .role-badge.coordinator {
                    background: #fff7ed;
                    color: #c2410c;
                }

                .role-badge.designer {
                    background: #fdf2f8;
                    color: #be185d;
                }

                .role-badge.neutral {
                    background: #f3f4f6;
                    color: #6b7280;
                }

                .status-badge.active {
                    background: #ecfdf5;
                    color: #047857;
                }

                .status-badge.pending {
                    background: #fffbeb;
                    color: #b45309;
                }

                .status-badge.inactive {
                    background: #f3f4f6;
                    color: #6b7280;
                }

                .actions {
                    display: flex;
                    align-items: center;
                    flex-wrap: wrap;
                    gap: 5px;
                }

                .actions button {
                    min-height: 29px;
                    padding: 0 10px;
                    border: 1px solid #e5e7eb;
                    border-radius: 6px;
                    background: #ffffff;
                    color: #374151;
                    font-family: inherit;
                    font-size: 9px;
                    font-weight: 700;
                    cursor: pointer;
                }

                .actions button:hover {
                    background: #f9fafb;
                }

                .actions button:disabled {
                    opacity: 0.5;
                    cursor: not-allowed;
                }

                .actions .delete {
                    border-color: #fecaca;
                    background: #fef2f2;
                    color: #b91c1c;
                }

                .actions .edit {
                    border-color: #dbeafe;
                    background: #eff6ff;
                    color: #1d4ed8;
                }

                .actions .activate {
                    border-color: #a7f3d0;
                    background: #ecfdf5;
                    color: #047857;
                }

                .actions .deactivate {
                    border-color: #fed7aa;
                    background: #fff7ed;
                    color: #c2410c;
                }

                .empty-state {
                    min-height: 300px;
                    padding: 40px 20px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    flex-direction: column;
                    text-align: center;
                    border: 1px dashed #d1d5db;
                    border-radius: 12px;
                    background: #ffffff;
                }

                .empty-icon {
                    width: 58px;
                    height: 58px;
                    margin-bottom: 13px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 13px;
                    background: #f3f4f6;
                    font-size: 25px;
                }

                .empty-state h2 {
                    margin: 0 0 6px;
                    font-size: 17px;
                }

                .empty-state p {
                    margin: 0;
                    color: #9ca3af;
                    font-size: 11px;
                }

                .pending-section {
                    margin-top: 32px;
                }

                .pending-section .empty-state {
                    min-height: 180px;
                }

                .modal-overlay {
                    position: fixed;
                    inset: 0;
                    z-index: 1000;
                    padding: 25px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: rgba(0, 0, 0, 0.45);
                    overflow-y: auto;
                }

                .modal {
                    width: min(620px, 100%);
                    max-height: calc(100vh - 50px);
                    padding: 24px;
                    overflow-y: auto;
                    border-radius: 14px;
                    background: #ffffff;
                    box-shadow: 0 25px 70px rgba(0, 0, 0, 0.18);
                }

                .modal-header {
                    display: flex;
                    align-items: flex-start;
                    justify-content: space-between;
                    margin-bottom: 22px;
                }

                .modal-header h2 {
                    margin: 0;
                    font-size: 21px;
                }

                .modal-header > button {
                    width: 34px;
                    height: 34px;
                    border: none;
                    border-radius: 7px;
                    background: #f3f4f6;
                    color: #6b7280;
                    font-size: 21px;
                    cursor: pointer;
                }

                .modal-header > button:disabled {
                    opacity: 0.5;
                    cursor: not-allowed;
                }

                .modal-error {
                    margin-bottom: 14px;
                    padding: 10px 12px;
                    border: 1px solid #fecaca;
                    border-radius: 8px;
                    background: #fef2f2;
                    color: #991b1b;
                    font-size: 11px;
                    line-height: 1.7;
                    text-align: right;
                }

                .force-warning {
                    margin-bottom: 14px;
                    padding: 10px 12px;
                    border: 1px solid #fed7aa;
                    border-radius: 8px;
                    background: #fff7ed;
                    color: #9a3412;
                    font-size: 11px;
                    line-height: 1.8;
                    text-align: right;
                }

                .form-grid {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 13px;
                    margin-bottom: 13px;
                }

                .form-grid label {
                    display: block;
                }

                .form-grid label span {
                    display: block;
                    margin-bottom: 6px;
                    color: #374151;
                    font-size: 10px;
                    font-weight: 700;
                }

                .form-grid input,
                .form-grid select {
                    width: 100%;
                    height: 40px;
                    padding: 0 10px;
                    border: 1px solid #e5e7eb;
                    border-radius: 7px;
                    outline: none;
                    background: #ffffff;
                    color: #111827;
                    font-family: inherit;
                    font-size: 11px;
                }

                .form-grid input:focus,
                .form-grid select:focus {
                    border-color: #9ca3af;
                }

                .form-grid select:disabled {
                    background: #f9fafb;
                    color: #9ca3af;
                    cursor: not-allowed;
                }

                .modal-actions {
                    display: flex;
                    justify-content: flex-end;
                    gap: 8px;
                    margin-top: 22px;
                }

                .modal-actions.center {
                    justify-content: center;
                }

                .modal-actions button {
                    min-height: 39px;
                    min-width: 90px;
                    padding: 0 17px;
                    border-radius: 7px;
                    font-family: inherit;
                    font-size: 10px;
                    font-weight: 700;
                    cursor: pointer;
                }

                .cancel-button {
                    border: 1px solid #e5e7eb;
                    background: #ffffff;
                    color: #374151;
                }

                .save-button {
                    border: none;
                    background: #111827;
                    color: #ffffff;
                }

                .save-button:disabled,
                .cancel-button:disabled {
                    opacity: 0.55;
                    cursor: not-allowed;
                }

                .delete-modal {
                    width: min(430px, 100%);
                    padding: 28px;
                    border-radius: 14px;
                    background: #ffffff;
                    text-align: center;
                }

                .delete-icon {
                    width: 58px;
                    height: 58px;
                    margin: 0 auto 14px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    border-radius: 14px;
                    background: #fef2f2;
                    font-size: 25px;
                }

                .delete-icon.approve-icon {
                    background: #ecfdf5;
                    color: #047857;
                    font-weight: 800;
                }

                .delete-modal h2 {
                    margin: 0 0 9px;
                    font-size: 19px;
                    line-height: 1.6;
                }

                .delete-modal p {
                    margin: 6px 0;
                    color: #6b7280;
                    font-size: 11px;
                }

                .delete-modal > strong {
                    display: block;
                    margin: 10px 0;
                    color: #111827;
                    font-size: 13px;
                }

                .danger-confirm {
                    border: none;
                    background: #dc2626;
                    color: #ffffff;
                }

                .danger-confirm:hover {
                    background: #b91c1c;
                }

                .danger-confirm:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                }

                .approve-confirm {
                    border: none;
                    background: #059669;
                    color: #ffffff;
                }

                .approve-confirm:hover {
                    background: #047857;
                }

                .approve-confirm:disabled {
                    opacity: 0.6;
                    cursor: not-allowed;
                }

                @media (max-width: 1150px) {

                    .stats {
                        grid-template-columns: repeat(3, 1fr);
                    }

                    .role-summary {
                        grid-template-columns: repeat(2, 1fr);
                    }

                    .filters {
                        flex-wrap: wrap;
                    }

                    .search-box {
                        min-width: 100%;
                    }

                }

                @media (max-width: 800px) {

                    .admin-users-content {
                        width: calc(100% - 28px);
                        padding-top: 28px;
                    }

                    .header-actions {
                        width: 100%;
                    }

                    .dashboard-button,
                    .refresh-button {
                        flex: 1;
                    }

                    .stats {
                        grid-template-columns: 1fr;
                    }

                    .form-grid {
                        grid-template-columns: 1fr;
                    }

                }

                @media (max-width: 550px) {

                    .role-summary {
                        grid-template-columns: 1fr;
                    }

                    .filters select {
                        width: 100%;
                    }

                    .modal-overlay {
                        padding: 12px;
                    }

                    .modal {
                        max-height: calc(100vh - 24px);
                        padding: 18px;
                    }

                }

            `}</style>

        </div>
    );
};

export default AdminUsers;