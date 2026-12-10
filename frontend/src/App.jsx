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
import ManagerProjectDetails from './pages/Manager/ManagerProjectDetails';

// =========================
// Account Manager
// =========================
import AccountManagerDashboard from './pages/AccountManager/AccountManagerDashboard';
import AccountManagerProjectDetails from './pages/AccountManager/AccountManagerProjectDetails';

// =========================
// Coordinator
// =========================
import CoordinatorDashboard from './pages/Coordinator/CoordinatorDashboard';
import CoordinatorProjectDetails from './pages/Coordinator/CoordinatorProjectDetails';

// =========================
// Designer
// =========================
import DesignerDashboard from './pages/Designer/DesignerDashboard';
import DesignerProjects from './pages/Designer/DesignerProjects';
import DesignerProjectDetails from './pages/Designer/DesignerProjectDetails';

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

                {/* الرابط القديم يحوّل على قسم المشاريع في الـ Dashboard */}
                <Route
                    path="/manager/projects"
                    element={<Navigate to="/manager/dashboard#projects" replace />}
                />

                <Route
                    path="/manager/projects/:projectId"
                    element={<ManagerProjectDetails />}
                />


                {/* ACCOUNT MANAGER ROUTES */}

                <Route
                    path="/account-manager/dashboard"
                    element={<AccountManagerDashboard />}
                />

                {/* الرابط القديم يحوّل على قسم المشاريع في الـ Dashboard */}
                <Route
                    path="/account-manager/projects"
                    element={<Navigate to="/account-manager/dashboard#projects" replace />}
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

                {/* الرابط القديم لصفحة التعيينات: التعيين بقى جوه تفاصيل المشروع */}
                <Route
                    path="/coordinator/projects/:projectId/assignments"
                    element={<Navigate to=".." relative="path" replace />}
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