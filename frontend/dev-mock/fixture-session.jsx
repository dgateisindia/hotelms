import React, { createContext, useContext, useState } from "react";
import { accounts } from "./fixtures";
import { resetFixtureApi } from "./fixture-api";

const PreviewSession = createContext(null);

export function PreviewSessionProvider({ children }) {
  const [role, setRole] = useState(null);

  function selectRole(nextRole) {
    resetFixtureApi(nextRole);
    setRole(nextRole);
  }

  return (
    <PreviewSession.Provider value={{ role, selectRole, signOut: () => selectRole(null) }}>
      {children}
    </PreviewSession.Provider>
  );
}

export function usePreviewSession() {
  const session = useContext(PreviewSession);
  if (!session) throw new Error("The preview session provider is required.");
  return session;
}

// These three hooks supply display state for the existing sidebar and topbar.
export function useUser() {
  const { role } = usePreviewSession();
  const account = accounts[role];
  const user = account && { ...account, primaryEmailAddress: { emailAddress: account.email } };
  return { isLoaded: true, isSignedIn: Boolean(role), user: user || null };
}

export function useAuth() {
  const { role, signOut } = usePreviewSession();
  return { isLoaded: true, isSignedIn: Boolean(role), signOut };
}

export function useClerk() {
  const { signOut } = usePreviewSession();
  return { signOut };
}
