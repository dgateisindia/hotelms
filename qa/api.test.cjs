const assert = require("node:assert/strict");
const { test } = require("node:test");
const { once } = require("node:events");
const path = require("node:path");
const { createRequire } = require("node:module");
const root = path.resolve(__dirname, "../backend");
const appRequire = createRequire(path.join(root, "package.json"));
const express = appRequire("express");

const admin = { role: "admin", admin_id: 9, hotel_id: 3, full_name: "Test Admin", email: "admin@example.test", status: "active", hotel_status: "active" };
const superAdmin = { role: "super_admin", superadmin_id: 5, admin_id: null, hotel_id: null, full_name: "Test Owner", email: "owner@example.test", status: "active", hotel_status: null };
const fixtures = {
  admin,
  superAdmin,
  inactive: { ...admin, status: "inactive" },
  inactiveHotel: { ...admin, hotel_status: "inactive" },
};

function mock(moduleName, exports) {
  const filename = appRequire.resolve(moduleName);
  require.cache[filename] = { id: filename, filename, loaded: true, exports };
}
mock("@clerk/express", {
  getAuth(req) {
    const userId = req.get("x-fixture-user");
    return { isAuthenticated: !!userId, userId, sessionId: userId && "fixture_session" };
  },
});
mock("@clerk/backend", { createClerkClient: () => ({}) });
mock("./config/db", {
  promisePool: {
    async query(sql, ids) {
      assert.match(sql, /FROM superadmins/);
      assert.match(sql, /FROM admins/);
      assert.doesNotMatch(sql, /FROM users/);
      assert.equal(ids[0], ids[1]);
      return [[fixtures[ids[0]]].filter(Boolean)];
    },
  },
});

const app = express();
app.use("/api/auth", appRequire("./routes/authRoutes"));
app.use("/api/users", appRequire("./routes/userRoutes"));

test("both Clerk /me routes enforce the active hotel and user contract", async () => {
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const origin = "http://127.0.0.1:" + server.address().port;
    for (const route of ["/api/auth/me", "/api/users/me"]) {
      for (const [user, expected] of [["", 401], ["missing", 403], ["inactive", 403], ["inactiveHotel", 403], ["admin", 200], ["superAdmin", 200]]) {
        const response = await fetch(origin + route, {
          headers: user ? { "x-fixture-user": user } : {},
          signal: AbortSignal.timeout(5000),
        });
        const body = await response.json();
        assert.equal(response.status, expected, route + " " + user);
        assert.equal(body.success, expected === 200);
        if (expected === 200) {
          const fixture = fixtures[user];
          assert.equal(body.user.role, fixture.role);
          assert.equal(body.user.hotelId, fixture.hotel_id);
          assert.equal(body.user.adminId, fixture.admin_id);
          if (route === "/api/auth/me") assert.equal(body.session.sessionId, "fixture_session");
          else assert.equal(body.session, undefined);
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
