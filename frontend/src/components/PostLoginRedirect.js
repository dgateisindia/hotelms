import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useUserRole } from "../hooks/useUserRole";

const ROLE_ROUTES = Object.freeze({
  super_admin: "/superadmin-dashboard",
  admin: "/admin-dashboard",
});

function PostLoginRedirect() {
  const navigate = useNavigate();
  const { state: loginState } = useLocation();

  const {
    role,
    loading,
    error,
    refreshRole,
  } = useUserRole();

  useEffect(() => {
    if (loading || error || !role) {
      return;
    }

    const destination = Object.prototype.hasOwnProperty.call(ROLE_ROUTES, role)
      ? ROLE_ROUTES[role]
      : undefined;

    if (!destination) {
      navigate("/403", {
        replace: true,
      });

      return;
    }

    const target = loginState?.returnTo;
    const safeReturnPath =
      loginState?.requiredRole === role &&
      typeof target?.pathname === "string" &&
      /^\/(?!\/)[^\\?#\u0000-\u0020]+$/.test(target.pathname) &&
      !/^\/(?:login|register|forgot-password)\/?$/i.test(target.pathname);

    navigate(safeReturnPath ? {
      pathname: target.pathname,
      search: typeof target.search === "string" ? target.search : "",
      hash: typeof target.hash === "string" ? target.hash : "",
    } : destination, {
      replace: true,
    });
  }, [
    role,
    loading,
    error,
    navigate,
    loginState,
  ]);

  if (loading) {
    return (
      <main className="auth-page">
        <section className="auth-panel-right">
          <div className="auth-form-header">
            <h2>Verifying Account</h2>

            <p>
              Please wait while your session and account role are
              being verified.
            </p>
          </div>
        </section>
      </main>
    );
  }

  if (error) {
    return (
      <main className="auth-page">
        <section className="auth-panel-right">
          <div className="auth-form-header">
            <h2>Account Verification Failed</h2>

            <p>
              Your account could not be verified.
            </p>
          </div>

          <div
            className="alert alert-error"
            role="alert"
          >
            {error}
          </div>

          <button
            type="button"
            className="btn btn-primary"
            onClick={refreshRole}
          >
            Retry Account Verification
          </button>
        </section>
      </main>
    );
  }

  return null;
}

export default PostLoginRedirect;