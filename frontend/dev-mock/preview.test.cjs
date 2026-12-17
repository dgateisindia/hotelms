const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createServer } = require("node:http");
const { test } = require("node:test");
const { createFixtureApi } = require("./fixture-api");
const { startPreview } = require("./server.cjs");

test("fixture roles and unsupported requests stay scoped", async () => {
  const api = createFixtureApi();
  await assert.rejects(api.get("/staff"), { status: 401 });
  assert.throws(() => api.reset("staff"), /Unknown preview account/);

  api.reset("super_admin");
  assert.equal((await api.get("/superadmin/hotels")).data.hotels[0].name, "Cedar Court Hotel");
  await assert.rejects(api.get("/admin/context"), { status: 403 });
  await assert.rejects(api.get("/staff"), { status: 403 });

  api.reset("admin");
  assert.equal((await api.get("/admin/context")).data.hotel.name, "Cedar Court Hotel");
  const result = await api.get("/dashboard/admin-daily-stats", { params: { date: "2026-12-04" } });
  assert.equal(result.data.stats.selectedDate, "2026-12-04");
  await assert.rejects(api.get("/superadmin/hotels"), { status: 403 });
  await assert.rejects(api.get("/bookings"), { code: "PREVIEW_UNAVAILABLE" });
  await assert.rejects(api.post("/bookings/1/payments"), { code: "PREVIEW_UNAVAILABLE" });
  await assert.rejects(api.get("https://example.invalid/api/staff"), { code: "PREVIEW_UNAVAILABLE" });
});

test("staff creation, editing and deletion persist only within one fixture session", async () => {
  const api = createFixtureApi();
  api.reset("admin");
  const before = (await api.get("/staff")).data;
  before[0].name = "Changed outside the fixture API";
  assert.equal((await api.get("/staff")).data[0].name, "Meera Iyer");

  await api.post("/staff", { name: "Fixture Staff" });
  const created = (await api.get("/staff")).data.find((row) => row.name === "Fixture Staff");
  assert.ok(created);
  await api.put(`/staff/${created.id}`, { name: "Updated Fixture Staff", id: 10, staffId: "other" });
  const updated = (await api.get("/staff")).data.find((row) => row.id === created.id);
  assert.equal(updated.name, "Updated Fixture Staff");
  assert.equal(updated.staffId, created.staffId);
  await api.delete(`/staff/${created.id}`);
  assert.equal((await api.get("/staff")).data.length, 2);
  await assert.rejects(api.delete(`/staff/${created.id}`), { status: 404 });
  await api.delete("/staff/920");
  api.reset();
  api.reset("admin");
  assert.equal((await api.get("/staff")).data.length, 2);
});

test("preview startup requires explicit development opt-in", async (t) => {
  const before = { NODE_ENV: process.env.NODE_ENV, HMS_MOCK_PREVIEW: process.env.HMS_MOCK_PREVIEW };
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  process.env.NODE_ENV = "development";
  delete process.env.HMS_MOCK_PREVIEW;
  await assert.rejects(startPreview(), /requires NODE_ENV=development/);
  process.env.NODE_ENV = "production";
  process.env.HMS_MOCK_PREVIEW = "1";
  await assert.rejects(startPreview(), /requires NODE_ENV=development/);
});

async function localPreview(t) {
  const previous = { NODE_ENV: process.env.NODE_ENV, HMS_MOCK_PREVIEW: process.env.HMS_MOCK_PREVIEW, HMS_MOCK_PORT: process.env.HMS_MOCK_PORT };
  Object.assign(process.env, { NODE_ENV: "development", HMS_MOCK_PREVIEW: "1", HMS_MOCK_PORT: "0" });
  try {
    const server = await startPreview();
    t.after(() => new Promise((resolve) => server.close(resolve)));
    assert.equal(server.address().address, "127.0.0.1");
    return `http://127.0.0.1:${server.address().port}`;
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("preview serves only its assets with network and form submissions blocked", async (t) => {
  const base = await localPreview(t);
  const page = await fetch(base);
  assert.ok(page.ok);
  assert.match(await page.text(), /HMS Development Preview/);
  assert.match(page.headers.get("content-security-policy"), /connect-src 'none'/);
  assert.match(page.headers.get("content-security-policy"), /form-action 'none'/);
  assert.equal((await fetch(`${base}/api/staff`)).status, 404);
  assert.equal((await fetch(`${base}/api/bookings/1/payments`, { method: "POST" })).status, 404);
  assert.equal((await fetch(`${base}/fixture-api.js`)).status, 404);
  assert.equal((await fetch(`${base}/preview.js`)).status, 200);
  assert.equal((await fetch(`${base}/preview.css`)).status, 200);
});

test("browser renders both real dashboards and Staff using fixtures only", {
  skip: !process.env.HMS_PLAYWRIGHT_MODULE && "Set HMS_PLAYWRIGHT_MODULE to an installed Playwright module.",
}, async (t) => {
  const { chromium } = require(process.env.HMS_PLAYWRIGHT_MODULE);
  const base = await localPreview(t);
  const browser = await chromium.launch({
    executablePath: process.env.HMS_CHROMIUM_EXECUTABLE,
    headless: true,
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(8000);
  const requests = [];
  const pageErrors = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(`${base}/#/staff`);
  await page.getByRole("heading", { name: "HMS preview sign-in" }).waitFor();
  assert.equal(await page.getByRole("button").count(), 2);
  await page.getByRole("button", { name: "HMS Super Admin", exact: true }).click();
  await page.getByText("Cedar Court Hotel", { exact: true }).first().waitFor();
  assert.match(page.url(), /#\/superadmin-dashboard$/);
  await page.evaluate(() => { location.hash = "/staff"; });
  await page.getByRole("heading", { name: "Preview access denied" }).waitFor();
  await page.getByRole("button", { name: "Exit preview" }).click();

  await page.getByRole("button", { name: "Hotel Admin", exact: true }).click();
  await page.getByText("Bookings Created", { exact: true }).waitFor();
  await page.getByText("Cedar Court Hotel", { exact: true }).first().waitFor();
  await page.getByRole("link", { name: "Staff", exact: true }).click();
  await page.getByRole("heading", { name: "Staff Management" }).waitFor();
  await page.getByRole("row").filter({ hasText: "Meera Iyer" }).waitFor();

  await page.getByRole("button", { name: "Add New Staff" }).click();
  await page.locator('[name="name"]').fill("Preview Test Person");
  await page.locator('[name="dept"]').selectOption("Front Office");
  await page.locator('[name="designation"]').selectOption("Receptionist");
  await page.locator('[name="phone"]').fill("9000000998");
  await page.locator('[name="email"]').fill("fixture@example.test");
  await page.locator('[name="salary"]').fill("28000");
  await page.locator('[name="joinDate"]').fill("2026-11-04");
  await page.locator('[name="emergencyContact"]').fill("9000000997");
  await page.locator('[name="status"]').selectOption("Active");
  await page.getByRole("button", { name: "Save Staff" }).click();
  await page.getByRole("row").filter({ hasText: "Preview Test Person" }).getByTitle("Edit").click();
  await page.locator('[name="name"]').fill("Updated Test Person");
  await page.getByRole("button", { name: "Save Staff" }).click();
  const editedRow = page.getByRole("row").filter({ hasText: "Updated Test Person" });
  await editedRow.getByTitle("Delete").click();
  await page.getByRole("button", { name: "Yes, Delete" }).click();
  await editedRow.waitFor({ state: "detached" });

  await page.evaluate(() => { location.hash = "/bookings"; });
  await page.getByRole("heading", { name: "Unavailable in this preview" }).waitFor();
  await page.getByRole("link", { name: "Staff", exact: true }).waitFor();
  await page.evaluate(() => { location.hash = "/superadmin-dashboard"; });
  await page.getByRole("heading", { name: "Preview access denied" }).waitFor();

  let canaryHits = 0;
  const canary = createServer((_req, res) => { canaryHits++; res.end(); });
  canary.listen(0, "127.0.0.1");
  await once(canary, "listening");
  t.after(() => new Promise((resolve) => canary.close(resolve)));
  const blocked = await page.evaluate(async (url) => {
    try { await fetch(url); return false; } catch { return true; }
  }, `http://127.0.0.1:${canary.address().port}/canary`);
  assert.equal(blocked, true);
  assert.equal(canaryHits, 0);

  await page.reload();
  await page.getByRole("heading", { name: "HMS preview sign-in" }).waitFor();
  assert.deepEqual(pageErrors, []);
  assert.ok(requests.length > 0);
  assert.deepEqual(requests.filter((url) => {
    const value = new URL(url);
    return value.origin !== base || value.pathname.startsWith("/api/");
  }), []);
});
