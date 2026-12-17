const { createServer } = require("node:http");
const { readFile } = require("node:fs/promises");
const { basename, extname, join, relative } = require("node:path");

const HOST = "127.0.0.1";
const FRONTEND = join(__dirname, "..");
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

async function startPreview() {
  if (process.env.NODE_ENV !== "development" || process.env.HMS_MOCK_PREVIEW !== "1") {
    throw new Error("Preview requires NODE_ENV=development and HMS_MOCK_PREVIEW=1.");
  }

  const port = Number(process.env.HMS_MOCK_PORT ?? 3010);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid HMS_MOCK_PORT.");

  const esbuild = require("esbuild");
  const outdir = join(__dirname, "preview-output");
  const result = await esbuild.build({
    absWorkingDir: FRONTEND,
    entryPoints: { preview: join(__dirname, "main.jsx") },
    outdir,
    write: false,
    bundle: true,
    platform: "browser",
    jsx: "automatic",
    metafile: true,
    assetNames: "assets/[name]-[hash]",
    loader: { ".js": "jsx", ".png": "file", ".jpg": "file", ".jpeg": "file", ".svg": "file", ".woff2": "file" },
    define: { "process.env.NODE_ENV": '"development"' },
    plugins: [{
      name: "hms-preview-fixtures",
      setup(build) {
        build.onResolve({ filter: /^@clerk\/clerk-react$/ }, () => ({ path: join(__dirname, "fixture-session.jsx") }));
        build.onResolve({ filter: /(?:^|\/)shared\/api\/apiClient(?:\.js)?$/ }, () => ({ path: join(__dirname, "fixture-api.js") }));
      },
    }],
  });

  const isolated = Object.keys(result.metafile.inputs).every((file) =>
    !/(^|\/)(?:node_modules\/(?:@clerk|axios)\/|src\/(?:index|App|shared\/api\/apiClient)\.js$)/.test(file.replace(/\\/g, "/"))
  );
  if (!isolated) throw new Error("Preview dependencies include an HMS production entry or network client.");

  const files = new Map(result.outputFiles.map((file) => [
    "/" + relative(outdir, file.path).replace(/\\/g, "/"), file.contents,
  ]));
  const html = await readFile(join(__dirname, "index.html"));
  files.set("/", html);
  files.set("/index.html", html);

  const server = createServer((req, res) => {
    res.setHeader("Content-Security-Policy", CSP);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    const pathname = req.url.split("?")[0];
    const body = files.get(pathname);
    if (!["GET", "HEAD"].includes(req.method) || !body) {
      res.writeHead(404).end();
      return;
    }
    const type = pathname === "/" ? ".html" : extname(basename(pathname));
    res.setHeader("Content-Type", contentTypes[type] || "application/octet-stream");
    res.end(req.method === "HEAD" ? undefined : body);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, resolve);
  });
  return server;
}

if (require.main === module) {
  startPreview().then((server) => {
    console.log(`HMS development preview: http://${HOST}:${server.address().port}`);
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { startPreview };
