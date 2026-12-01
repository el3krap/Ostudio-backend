
import React from 'react';
import {
    BrowserRouter,
    Routes,
    Route,
    Navigate
} from 'react-router-dom';

// =========================
// Auth
// =========================
import Login from './pages/Auth/Login.jsx';
import Signup from './pages/Auth/Signup';

// =========================
// Admin
// =========================
import AdminDashboard from './pages/Admin/AdminDashboard';
import AdminUsers from './pages/Admin/AdminUsers';
import AdminProjects from './pages/Admin/AdminProjects';

// =========================
// Manager
// =========================
import ManagerDashboard from './pages/Manager/ManagerDashboard';
import ManagerProjects from './pages/Manager/ManagerProjects';
import ManagerProjectDetails from './pages/Manager/ManagerProjectDetails';
import ManagerTasks from './pages/Manager/ManagerTasks';

// =========================
// Account Manager
// =========================
import AccountManagerDashboard from './pages/AccountManager/AccountManagerDashboard';
import AccountManagerProjects from './pages/AccountManager/AccountManagerProjects';
import AccountManagerProjectDetails from './pages/AccountManager/AccountManagerProjectDetails';

// =========================
// Coordinator
// =========================
import CoordinatorDashboard from './pages/Coordinator/CoordinatorDashboard';
import CoordinatorProjectDetails from './pages/Coordinator/CoordinatorProjectDetails';
import CoordinatorAssignments from './pages/Coordinator/CoordinatorAssignments';
import CoordinatorTasks from './pages/Coordinator/CoordinatorTasks';

// =========================
// Designer
// =========================
import DesignerDashboard from './pages/Designer/DesignerDashboard';
import DesignerProjects from './pages/Designer/DesignerProjects';
import DesignerProjectDetails from './pages/Designer/DesignerProjectDetails';

// ======================================================
// Temporary Designer Tasks Page
// ======================================================

function DesignerTasksFallback() {
    return (
        <div
            dir="rtl"
            style={{
                minHeight: '100vh',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '24px',
                fontFamily: 'Arial, sans-serif',
                background: '#f8fafc',
                textAlign: 'center'
            }}
        >
            <h2>مهام المصمم</h2>

            <p>
                صفحة مهام المصمم غير متاحة حالياً.
            </p>

            <button
                onClick={() => {
                    window.location.href = '/designer/dashboard';
                }}
                style={{
                    padding: '12px 24px',
                    background: '#111827',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '8px',
                    cursor: 'pointer'
                }}
            >
                العودة إلى لوحة التحكم
            </button>
        </div>
    );
}

// ======================================================
// App
// ======================================================

function App() {
    return (
        <BrowserRouter>
            <Routes>

                {/* PUBLIC AUTH ROUTES */}

                <Route
                    path="/"
                    element={<Navigate to="/login" replace />}
                />

                <Route
                    path="/login"
                    element={<Login />}
                />

                <Route
                    path="/signup"
                    element={<Signup />}
                />


                {/* ADMIN ROUTES */}

                <Route
                    path="/admin/dashboard"
                    element={<AdminDashboard />}
                />

                <Route
                    path="/admin/users"
                    element={<AdminUsers />}
                />

                <Route
                    path="/admin/projects"
                    element={<AdminProjects />}
                />

                <Route
                    path="/admin/projects/:projectId"
                    element={<AdminProjects />}
                />


                {/* MANAGER ROUTES */}

                <Route
                    path="/manager/dashboard"
                    element={<ManagerDashboard />}
                />

                <Route
                    path="/manager/projects"
                    element={<ManagerProjects />}
                />

                <Route
                    path="/manager/projects/:projectId"
                    element={<ManagerProjectDetails />}
                />

                <Route
                    path="/manager/tasks"
                    element={<ManagerTasks />}
                />

                <Route
                    path="/manager/tasks/:taskId"
                    element={<ManagerTasks />}
                />


                {/* ACCOUNT MANAGER ROUTES */}

                <Route
                    path="/account-manager/dashboard"
                    element={<AccountManagerDashboard />}
                />

                <Route
                    path="/account-manager/projects"
                    element={<AccountManagerProjects />}
                />

                <Route
                    path="/account-manager/projects/:projectId"
                    element={<AccountManagerProjectDetails />}
                />


                {/* COORDINATOR ROUTES */}

                <Route
                    path="/coordinator/dashboard"
                    element={<CoordinatorDashboard />}
                />

                <Route
                    path="/coordinator/projects/:projectId"
                    element={<CoordinatorProjectDetails />}
                />

                <Route
                    path="/coordinator/projects/:projectId/assignments"
                    element={<CoordinatorAssignments />}
                />

                <Route
                    path="/coordinator/tasks"
                    element={<CoordinatorTasks />}
                />

                <Route
                    path="/coordinator/tasks/:taskId"
                    element={<CoordinatorTasks />}
                />


                {/* DESIGNER ROUTES */}

                <Route
                    path="/designer/dashboard"
                    element={<DesignerDashboard />}
                />

                <Route
                    path="/designer/projects"
                    element={<DesignerProjects />}
                />

                <Route
                    path="/designer/projects/:projectId"
                    element={<DesignerProjectDetails />}
                />

                <Route
                    path="/designer/tasks"
                    element={<DesignerTasksFallback />}
                />

                <Route
                    path="/designer/tasks/:taskId"
                    element={<DesignerTasksFallback />}
                />


                {/* 404 ROUTE */}

                <Route
                    path="*"
                    element={<Navigate to="/login" replace />}
                />

            </Routes>
        </BrowserRouter>
    );
}

export default App;
