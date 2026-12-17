import React, {
  useEffect,
} from "react";

import {
  SignedIn,
  SignedOut,
  useAuth,
  useClerk,
} from "@clerk/clerk-react";

import {
  createBrowserRouter,
  createRoutesFromElements,
  RouterProvider,
  Navigate,
  Route,
  useLocation,
} from "react-router-dom";


/* ============================================================
   AUTH PAGES
============================================================ */

import LoginPage from "./pages/Login/LoginPage";

import RegisterPage from "./pages/RegisterPage/RegisterPage";

import ForgotPassword from "./pages/ForgotPassword/ForgotPassword";


/* ============================================================
   ADMIN PAGES
============================================================ */

/*
 * Legacy shared Admin shell.
 *
 * Kept temporarily for operational pages that have not yet
 * been migrated into the new Admin Workspace.
 */


import { AdminDashboard } from "./features/dashboard";
import { Billing } from "./features/billing";
import { Staff } from "./features/staff";
import { Attendance } from "./features/attendance";
import { Payroll } from "./features/payroll";
import { Reports } from "./features/reports";
import {
  CustomerRequests,
  CustomerRequestPage,
} from "./features/customer-requests";

import { QRCodePage } from "./features/qr-code";



/* ============================================================
   ADMIN LAYOUTS
============================================================ */

import AdminWorkspaceLayout from "./layouts/AdminWorkspaceLayout/AdminWorkspaceLayout";

import {
  Rooms,
  RoomDetailsPage,
} from "./features/rooms";

import { HousekeepingPage } from "./features/housekeeping";
import { MaintenancePage } from "./features/maintenance";

import { Customers, CustomerDetailsPage } from "./features/customers";

import Bookings from "./pages/Bookings/Bookings";

import { BookingDesk } from "./features/booking-desk";

import ReservationGroupDetails from "./pages/ReservationGroupDetails/ReservationGroupDetails";
import { ReservationWorkspace } from "./features/reservations";

import { Settings } from "./features/settings";
import ProfileSecurityPage, { SuperAdminProfileSecurityPage } from "./features/profile-security/ProfileSecurityPage";

/* ============================================================
   SUPER ADMIN PAGES
============================================================ */

import SuperAdminDashboard from "./pages/SuperAdminDashboard";

import SuperAdminHotels from "./pages/SuperAdminHotels/SuperAdminHotels";
import SuperAdminAdmins from "./pages/SuperAdminAdmins/SuperAdminAdmins";
import SuperAdminReports from "./pages/SuperAdminReports/SuperAdminReports";

import HotelOverview from "./pages/HotelOverview/HotelOverview";

import HotelTeam from "./pages/HotelTeam/HotelTeam";
import HotelOperations from "./pages/HotelOperations/HotelOperations";
import HotelFinance from "./pages/HotelFinance/HotelFinance";
import HotelQrSettings from "./pages/HotelQrSettings/HotelQrSettings";


/* ============================================================
   SUPER ADMIN LAYOUTS
============================================================ */

import SelectedHotelLayout from "./layouts/SelectedHotelLayout/SelectedHotelLayout";


/* ============================================================
   AUTH / ROUTE HELPERS
============================================================ */

import PostLoginRedirect from "./components/PostLoginRedirect";

import RequireSuperAdmin from "./routes/RequireSuperAdmin";


/* ============================================================
   API
============================================================ */

import { setupApiClientAuth } from "./shared/api/apiClient";


/* ============================================================
   ERROR PAGES
============================================================ */

import {
  Error400,
  Error401,
  Error403,
  Error404,
  Error500,
  Error503,
} from "./pages/Error/ErrorPages";


import "./styles/HmsPageHeaderLock.css";

/* ============================================================
   API CLIENT AUTH BRIDGE

   Connect Clerk session token with centralized Axios client.
============================================================ */

function ApiClientAuthBridge() {
  const { isLoaded, getToken, sessionId } = useAuth();
  const clerk = useClerk();

  useEffect(() => {
    if (!isLoaded) return;

    return setupApiClientAuth(getToken, {
      sessionId,
      getActiveSessionId: () => clerk.session?.id,
      onSessionExpired: (expiredSessionId) =>
        clerk.signOut({ sessionId: expiredSessionId, redirectUrl: "/login" }),
    });
  }, [clerk, getToken, isLoaded, sessionId]);

  return null;
}


/* ============================================================
   LEGACY ADMIN PROTECTED ROUTE

   Temporary compatibility wrapper for Admin pages that still
   use the old Dashboard.js shared shell.

   These pages will be migrated one-by-one.
============================================================ */



/* ============================================================
   NEW HOTEL ADMIN WORKSPACE PROTECTION

   Frontend requires Clerk sign-in.

   Final authorization is performed by:
   GET /api/admin/context

   Backend verifies:
   - Clerk session
   - HMS account
   - Admin role
   - assigned hotel
   - Admin status
   - hotel status
============================================================ */

function LoginWithReturnPath({ requiredRole }) {
  const { pathname, search, hash } = useLocation();

  return (
    <Navigate
      to="/login"
      replace
      state={{ returnTo: { pathname, search, hash }, requiredRole }}
    />
  );
}

function ProtectedAdminWorkspace({
  children,
}) {
  return (
    <>
      <SignedIn>
        {children}
      </SignedIn>

      <SignedOut>
        <LoginWithReturnPath requiredRole="admin" />
      </SignedOut>
    </>
  );
}


/* ============================================================
   SUPER ADMIN PROTECTED ROUTE
============================================================ */

function ProtectedSuperAdmin({
  children,
}) {
  return (
    <>
      <SignedIn>

        <RequireSuperAdmin>
          {children}
        </RequireSuperAdmin>

      </SignedIn>


      <SignedOut>
        <LoginWithReturnPath requiredRole="super_admin" />
      </SignedOut>
    </>
  );
}


/* ============================================================
   APPLICATION
============================================================ */

const appRouter = createBrowserRouter(
  createRoutesFromElements(
    <>

          {/* ==================================================
              AUTH
          ================================================== */}

          <Route
            path="/login"
            element={
              <>
                <SignedOut>
                  <LoginPage />
                </SignedOut>


                <SignedIn>
                  <PostLoginRedirect />
                </SignedIn>
              </>
            }
          />


          <Route
            path="/register"
            element={
              <RegisterPage
                mode="selfRegister"
              />
            }
          />


          <Route
            path="/forgot-password"
            element={
              <>
                <SignedOut>
                  <ForgotPassword />
                </SignedOut>


                <SignedIn>
                  <PostLoginRedirect />
                </SignedIn>
              </>
            }
          />


          {/* ==================================================
              SUPER ADMIN PORTFOLIO
          ================================================== */}

          <Route
            path="/superadmin-dashboard"
            element={
              <ProtectedSuperAdmin>

                <SuperAdminDashboard />

              </ProtectedSuperAdmin>
            }
          />


          <Route
            path="/superadmin/profile-security"
            element={
              <ProtectedSuperAdmin>

                <SuperAdminProfileSecurityPage />

              </ProtectedSuperAdmin>
            }
          />


          <Route
            path="/superadmin/hotels"
            element={
              <ProtectedSuperAdmin>

                <SuperAdminHotels />

              </ProtectedSuperAdmin>
            }
          />


          {/* SUPER ADMIN-SA3A — PORTFOLIO HOTEL ADMINS */}

          <Route
            path="/superadmin/admins"
            element={
              <ProtectedSuperAdmin>
                <SuperAdminAdmins />
              </ProtectedSuperAdmin>
            }
          />

          {/* SUPER ADMIN-SA4B — PORTFOLIO REPORTS */}
          <Route
            path="/superadmin/reports"
            element={
              <ProtectedSuperAdmin>
                <SuperAdminReports />
              </ProtectedSuperAdmin>
            }
          />
          {/* ==================================================
              SELECTED HOTEL WORKSPACE
          ================================================== */}

          <Route
            path="/superadmin/hotels/:hotelDisplayId"
            element={
              <ProtectedSuperAdmin>

                <SelectedHotelLayout />

              </ProtectedSuperAdmin>
            }
          >

            <Route
              index
              element={
                <Navigate
                  to="overview"
                  replace
                />
              }
            />


            <Route
              path="overview"
              element={
                <HotelOverview />
              }
            />


            <Route
              path="operations"
              element={
                <HotelOperations />
              }
            />

            <Route
              path="finance"
              element={
                <HotelFinance />
              }
            />

            <Route
              path="settings"
              element={
                <HotelQrSettings />
              }
            />

            <Route
              path="team"
              element={
                <HotelTeam />
              }
            />

          </Route>


          {/* ==================================================
              NEW HOTEL ADMIN WORKSPACE

              This is the first route migrated away from the
              old shared Dashboard.js shell.
          ================================================== */}

          <Route
            element={
              <ProtectedAdminWorkspace>
                <AdminWorkspaceLayout />
              </ProtectedAdminWorkspace>
            }
          >

            <Route
              path="/admin-dashboard"
              element={
                <AdminDashboard />
              }
            />

            <Route
              path="/booking-desk"
              element={
                <BookingDesk />
              }
            />

            <Route
              path="/bookings"
              element={
                <Bookings />
              }
            />

            <Route
              path="/bookings/groups/:groupId"
              element={
                <ReservationGroupDetails />
              }
            />

              <Route
                path="/reservations/:groupId"
                element={
                  <ReservationWorkspace />
                }
              />

            <Route
              path="/rooms"
              element={
                <Rooms />
              }
            />

            <Route
              path="/rooms/:roomId"
              element={
                <RoomDetailsPage />
              }
            />

            <Route
              path="/housekeeping"
              element={
                <HousekeepingPage />
              }
            />

            <Route
              path="/maintenance"
              element={
                <MaintenancePage />
              }
            />

            <Route
              path="/customers"
              element={
                <Customers />
              }
            />

            <Route
              path="/customers/:customerId"
              element={
                <CustomerDetailsPage />
              }
            />

            
            <Route
              path="/billing"
              element={<Billing />}
            />

            <Route
              path="/staff"
              element={<Staff />}
            />

            <Route
              path="/attendance"
              element={<Attendance />}
            />

            <Route
              path="/payroll"
              element={<Payroll />}
            />

            <Route
              path="/reports"
              element={<Reports />}
            />
            <Route
              path="/notifications"
              element={<CustomerRequests />}
            />
<Route
              path="/settings"
              element={
                <Settings />
              }
            />

          

            <Route
              path="/qrcode"
              element={
                <QRCodePage />
              }
            />

            <Route
              path="/profile-security"
              element={
                <ProfileSecurityPage />
              }
            />

</Route>


          {/* ==================================================
              OLD /dashboard COMPATIBILITY

              Never maintain two separate Admin dashboard URLs.
          ================================================== */}

          <Route
            path="/dashboard"
            element={
              <Navigate
                to="/admin-dashboard"
                replace
              />
            }
          />


          {/* ==================================================
              LEGACY ADMIN OPERATIONAL PAGES

              These remain working while each page is migrated
              into AdminWorkspaceLayout one-by-one.
          ================================================== */}






          {/* ==================================================
              HOTEL ADMIN QR PAGE
          ================================================== */}

          


          {/* ==================================================
              PUBLIC QR CUSTOMER REQUEST
          ================================================== */}

          <Route
            path="/customer-request/:publicToken"
            element={
              <CustomerRequestPage />
            }
          />


          {/* ==================================================
              ERROR ROUTES
          ================================================== */}

          <Route
            path="/400"
            element={
              <Error400 />
            }
          />


          <Route
            path="/401"
            element={
              <Error401 />
            }
          />


          <Route
            path="/403"
            element={
              <Error403 />
            }
          />


          <Route
            path="/404"
            element={
              <Error404 />
            }
          />


          <Route
            path="/500"
            element={
              <Error500 />
            }
          />


          <Route
            path="/503"
            element={
              <Error503 />
            }
          />


          {/* ==================================================
              ROOT / FALLBACK
          ================================================== */}

          <Route
            path="/"
            element={
              <Navigate
                to="/login"
                replace
              />
            }
          />


          <Route
            path="*"
            element={
              <Error404 />
            }
          />

        </>
  )
);

function App() {
  return (
    <>
      <ApiClientAuthBridge />


      <RouterProvider router={appRouter} />
    </>
  );
}


export default App;
