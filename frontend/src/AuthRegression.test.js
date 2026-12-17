import React from "react";
import { createRoot } from "react-dom/client";
import { act as legacyAct } from "react-dom/test-utils";
import { useAuth } from "@clerk/clerk-react";
import apiClient, { setupApiClientAuth } from "./shared/api/apiClient";
import { HmsAccountProvider, useUserRole } from "./hooks/useUserRole";

jest.mock("@clerk/clerk-react", () => ({ useAuth: jest.fn() }));

const act = React.act || legacyAct;

function AccountReader() {
  const { role, loading } = useUserRole();
  return <output>{loading ? "loading" : role || "signed out"}</output>;
}

test("AUTH-008 shares account loading and clears the old role on session change", async () => {
  const priorFlag = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  const getToken = jest.fn().mockResolvedValue("fixture-token");
  const get = jest.spyOn(apiClient, "get");
  const setSession = sessionId =>
    useAuth.mockReturnValue({ isLoaded: true, isSignedIn: true, sessionId, getToken });
  const render = () => root.render(
    <React.StrictMode>
      <HmsAccountProvider>
        <AccountReader />
        <AccountReader />
      </HmsAccountProvider>
    </React.StrictMode>
  );
  const roles = () => Array.from(host.querySelectorAll("output"), node => node.textContent);

  try {
    setSession("session-a");
    get.mockResolvedValueOnce({ data: { user: { role: "admin" } } });
    await act(async () => { render(); });
    expect(get).toHaveBeenCalledTimes(1);
    expect(roles()).toEqual(["admin", "admin"]);

    let finish;
    get.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    setSession("session-b");
    await act(async () => { render(); });
    expect(get).toHaveBeenCalledTimes(2);
    expect(roles()).toEqual(["loading", "loading"]);

    await act(async () => { finish({ data: { user: { role: "super_admin" } } }); });
    expect(roles()).toEqual(["super_admin", "super_admin"]);
    expect(get).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => { root.unmount(); });
    get.mockRestore();
    globalThis.IS_REACT_ACT_ENVIRONMENT = priorFlag;
  }
});

test("AUTH-009 recovers once for concurrent current-session 401s and ignores 403s", async () => {
  const recover = jest.fn().mockResolvedValue(undefined);
  const cleanup = setupApiClientAuth(async () => "fixture-token", {
    sessionId: "current",
    getActiveSessionId: () => "current",
    onSessionExpired: recover,
  });

  function request(status) {
    return apiClient.get("/auth/me", {
      adapter: config => Promise.reject({
        config,
        response: { status, data: {}, headers: {} },
      }),
    });
  }

  try {
    await expect(request(403)).rejects.toMatchObject({ code: "ACCESS_FORBIDDEN" });
    expect(recover).not.toHaveBeenCalled();

    const results = await Promise.allSettled([request(401), request(401)]);
    expect(results.map(result => result.reason?.code)).toEqual([
      "AUTH_REQUIRED", "AUTH_REQUIRED",
    ]);
    expect(recover).toHaveBeenCalledTimes(1);
    expect(recover).toHaveBeenCalledWith("current");
  } finally {
    cleanup();
  }
});