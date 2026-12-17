const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { once } = require("node:events");
const { test } = require("node:test");
const { build } = require("esbuild");
const { chromium } = require("playwright");

test("Collect Payment reopens, then retries the original amount and key", { timeout: 30000 }, async (t) => {
  const bundle = await build({
    entryPoints: [path.join(__dirname, "fixtures/room-payment.jsx")],
    nodePaths: [path.join(__dirname, "../frontend/node_modules")],
    bundle: true,
    write: false,
    loader: { ".js": "jsx" },
    define: { "process.env.REACT_APP_API_URL": '"/api"' },
  });
  const server = http.createServer((req, res) => {
    if (req.url === "/fixture.js") {
      res.writeHead(200, { "Content-Type": "text/javascript" });
      res.end(bundle.outputFiles[0].contents);
    } else if (req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html" });
      res.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/fixture.js"></script>');
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const browser = await chromium.launch(process.env.HMS_TEST_CHROMIUM_PATH
    ? { executablePath: process.env.HMS_TEST_CHROMIUM_PATH }
    : {});
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const calls = [];
  await page.route("**/api/bookings/54/payments", async (route) => {
    const request = route.request();
    calls.push({ method: request.method(), key: request.headers()["idempotency-key"], payload: request.postDataJSON() });
    if (calls.length === 1) {
      await route.abort("failed");
    } else {
      await route.fulfill({ status: 201, json: { success: true, data: { paymentId: 50 } } });
    }
  });

  await page.goto("http://127.0.0.1:" + server.address().port);
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Open payment" }).click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await dialog.waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Open payment" }).click();
  const amount = dialog.getByLabel("Payment amount");
  await amount.fill("125");
  await dialog.getByRole("button", { name: "Collect Payment" }).click();
  await dialog.getByRole("alert").waitFor();
  assert.ok(await amount.isDisabled());
  await dialog.getByRole("button", { name: "Retry Same Payment" }).click();
  await page.getByText("Payment 50", { exact: true }).waitFor();
  await dialog.waitFor({ state: "hidden" });

  assert.equal(calls.length, 2);
  assert.match(calls[0].key, /^[a-f0-9-]{36}$/);
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].payload.amount, 125);
  assert.deepEqual(calls[1], calls[0]);
});
