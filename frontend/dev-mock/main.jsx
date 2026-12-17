import React from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { PreviewSessionProvider, usePreviewSession } from "./fixture-session";
import SuperAdminDashboard from "../src/pages/SuperAdminDashboard";
import AdminWorkspaceLayout from "../src/layouts/AdminWorkspaceLayout/AdminWorkspaceLayout";
import SuperAdminLayout from "../src/layouts/SuperAdminLayout/SuperAdminLayout";
import SuperAdminSidebar from "../src/components/navigation/SuperAdminSidebar/SuperAdminSidebar";
import SuperAdminTopbar from "../src/components/navigation/SuperAdminTopbar/SuperAdminTopbar";
import AdminDashboard from "../src/features/dashboard/AdminDashboard";
import Staff from "../src/features/staff/Staff";
import "../src/styles/global.css";
import "./preview.css";

const dashboardPath = {
  super_admin: "/superadmin-dashboard",
  admin: "/admin-dashboard",
};

function SignIn() {
  const { role, selectRole } = usePreviewSession();
  if (role) return <Navigate replace to={dashboardPath[role]} />;

  return (
    <main className="hms-mock-login">
      <section aria-labelledby="preview-heading" className="hms-mock-card">
        <p className="hms-mock-label">Development Preview · Synthetic Data</p>
        <h1 id="preview-heading">HMS preview sign-in</h1>
        <p>Choose a test account to open its workspace.</p>
        <button type="button" onClick={() => selectRole("super_admin")}>HMS Super Admin</button>
        <button type="button" onClick={() => selectRole("admin")}>Hotel Admin</button>
      </section>
    </main>
  );
}

function RequirePreviewRole({ expectedRole }) {
  const { role } = usePreviewSession();
  if (!role) return <Navigate replace to="/login" />;
  if (role !== expectedRole) return <AccessDenied />;
  return <Outlet />;
}

function AccessDenied() {
  const { role } = usePreviewSession();
  return (
    <section className="hms-mock-state">
      <h1>Preview access denied</h1>
      <p>This page requires a different preview role.</p>
      <Link to={dashboardPath[role] || "/login"}>Back to dashboard</Link>
    </section>
  );
}

function Unavailable() {
  const { role } = usePreviewSession();
  return (
    <section className="hms-mock-state">
      <h1>Unavailable in this preview</h1>
      <Link to={dashboardPath[role]}>Back to dashboard</Link>
    </section>
  );
}

function PreviewFallbackLayout() {
  const { role } = usePreviewSession();
  if (!role) return <Navigate replace to="/login" />;
  return role === "admin"
    ? <AdminWorkspaceLayout />
    : (
      <SuperAdminLayout sidebar={<SuperAdminSidebar />} topbar={<SuperAdminTopbar title="Development Preview" />}>
        <Outlet />
      </SuperAdminLayout>
    );
}

function PreviewRoutes() {
  const { role, signOut } = usePreviewSession();
  return (
    <>
      {role && (
        <aside className="hms-mock-indicator" aria-label="Preview session">
          Synthetic data <button type="button" onClick={signOut}>Exit preview</button>
        </aside>
      )}
      <Routes>
        <Route path="/login" element={<SignIn />} />
        <Route path="/" element={<Navigate replace to="/login" />} />
        <Route element={<RequirePreviewRole expectedRole="super_admin" />}>
          <Route path="/superadmin-dashboard" element={<SuperAdminDashboard />} />
          <Route element={<PreviewFallbackLayout />}>
            <Route path="/superadmin/*" element={<Unavailable />} />
          </Route>
        </Route>
        <Route element={<RequirePreviewRole expectedRole="admin" />}>
          <Route element={<AdminWorkspaceLayout />}>
            <Route path="/admin-dashboard" element={<AdminDashboard />} />
            <Route path="/staff" element={<Staff />} />
          </Route>
        </Route>
        <Route element={<PreviewFallbackLayout />}>
          <Route path="*" element={<Unavailable />} />
        </Route>
      </Routes>
    </>
  );
}

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <PreviewSessionProvider>
      <HashRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <PreviewRoutes />
      </HashRouter>
    </PreviewSessionProvider>
  </React.StrictMode>
);
