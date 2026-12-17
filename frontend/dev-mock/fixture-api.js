const { accounts, dashboard, hotel, staff } = require("./fixtures");

function failure(status, code, message) {
  return Object.assign(new Error(message), { status, code, response: { status, data: { code, message } } });
}

function createFixtureApi() {
  let role = null;
  let rows = [];
  let nextId = 950;

  function reset(nextRole = null) {
    if (nextRole !== null && !Object.hasOwn(accounts, nextRole)) throw new Error("Unknown preview account.");
    role = nextRole;
    rows = structuredClone(staff);
    nextId = 950;
  }

  function requireRole(expected) {
    if (role !== expected) throw failure(403, "PREVIEW_ACCESS_DENIED", "This action is unavailable for the selected preview role.");
  }

  async function request(method, path, body, options) {
    if (!role) throw failure(401, "PREVIEW_SIGN_IN_REQUIRED", "Select a preview account first.");
    let data;
    if (method === "GET" && path === "/superadmin/hotels") {
      requireRole("super_admin");
      data = { success: true, summary: { totalHotels: 1, activeHotels: 1, pendingHotels: 0, rejectedHotels: 0 }, hotels: [hotel] };
    } else if (method === "GET" && path === "/admin/context") {
      requireRole("admin");
      data = { success: true, admin: accounts.admin, hotel, pendingRequests: hotel.pendingRequests };
    } else if (method === "GET" && path === "/dashboard/admin-daily-stats") {
      requireRole("admin");
      data = { success: true, stats: dashboard(options?.params?.date) };
    } else if (path === "/staff" && (method === "GET" || method === "POST")) {
      requireRole("admin");
      if (method === "GET") {
        data = rows;
      } else {
        const id = nextId++;
        rows.push({ ...body, id, staffId: `STF-${id}` });
        data = { success: true };
      }
    } else if ((method === "PUT" || method === "DELETE") && /^\/staff\/\d+$/.test(path)) {
      requireRole("admin");
      const id = Number(path.slice("/staff/".length));
      const index = rows.findIndex((row) => row.id === id);
      if (index < 0) throw failure(404, "PREVIEW_STAFF_NOT_FOUND", "Fixture staff record was not found.");
      if (method === "PUT") {
        rows[index] = { ...rows[index], ...body, id, staffId: rows[index].staffId };
      } else {
        rows.splice(index, 1);
      }
      data = { success: true };
    } else {
      throw failure(404, "PREVIEW_UNAVAILABLE", "This action is unavailable in the development preview.");
    }
    return { data: structuredClone(data) };
  }

  return {
    reset,
    get: (path, options) => request("GET", path, null, options),
    post: (path, body) => request("POST", path, body),
    put: (path, body) => request("PUT", path, body),
    delete: (path) => request("DELETE", path),
  };
}

const api = createFixtureApi();
exports.createFixtureApi = createFixtureApi;
exports.resetFixtureApi = api.reset;
exports.getApiErrorMessage = (error) => error?.message || "Preview request failed.";
exports.default = api;
Object.defineProperty(exports, "__esModule", { value: true });
