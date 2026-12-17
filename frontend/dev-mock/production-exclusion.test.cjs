const assert = require("node:assert/strict");
const { existsSync, readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");

const frontend = join(__dirname, "..");
const build = process.env.HMS_PRODUCTION_BUILD_DIR || join(frontend, "build");
const markers = [
  "HMS preview sign-in",
  "Cedar Court Hotel",
  "PREVIEW_SIGN_IN_REQUIRED",
  "fixture-session.jsx",
  "fixture-api.js",
  "dev-mock/",
];

function* filesAt(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const filename = join(directory, entry.name);
    if (entry.isDirectory()) yield* filesAt(filename);
    else yield filename;
  }
}

test("standard start and production entries stay on the Clerk application", () => {
  const { scripts } = require("../package.json");
  const standardEntry = readFileSync(join(frontend, "src", "index.js"), "utf8");
  assert.equal(scripts.start, "react-scripts start");
  assert.equal(scripts.build, "react-scripts build");
  assert.match(standardEntry, /<ClerkProvider/);
  assert.doesNotMatch(standardEntry, /dev-mock|fixture/);
  assert.equal(existsSync(join(frontend, "public", "dev-mock")), false);
});

test("built production assets and source maps exclude fixture code and data", {
  skip: !existsSync(join(build, "asset-manifest.json")) && "Build first or set HMS_PRODUCTION_BUILD_DIR.",
}, () => {
  let checked = 0;
  for (const file of filesAt(build)) {
    if (!/\.(js|css|html|json|map|txt)$/.test(file)) continue;
    const content = readFileSync(file, "utf8");
    for (const marker of markers) assert.ok(!content.includes(marker), `${marker} leaked into ${file}`);
    checked += 1;
  }
  assert.ok(checked >= 3, "Expected the production HTML and generated assets.");
});
