// Browser e2e for webrun-tailwind: the same bundle of `compileTailwind` (Tailwind's stylesheets
// and a project @import from a MemFilesApi, used-classes mode) runs in Node and in Chromium,
// and both must give the same CSS. The vitest suite cannot show that it runs in a browser.
//
// Usage: node e2e/browser.mjs   (PW_CHROMIUM=/path/to/chrome to pick the browser)

import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import * as esbuild from "esbuild-wasm";
import { chromium } from "playwright";

const here = import.meta.dirname;
const twDir = dirname(createRequire(import.meta.url).resolve("tailwindcss/index.css"));
const tailwind = Object.fromEntries(
  ["index.css", "preflight.css", "theme.css", "utilities.css"].map((n) => [
    n,
    readFileSync(join(twDir, n), "utf8"),
  ]),
);

// One bundle for both runtimes (platform browser: no Node built-ins may be reached).
const built = await esbuild.build({
  entryPoints: [join(here, "compile.ts")],
  bundle: true,
  write: false,
  format: "esm",
  platform: "browser",
  target: "es2022",
  logLevel: "silent",
});
const code = built.outputFiles[0].text;
const inNode = await (
  await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`)
).run(tailwind);

const page = `<!doctype html><meta charset="utf-8"><script type="module">
import { run } from "/compile.js";
window.result = fetch("/tailwind.json").then((r) => r.json()).then(run)
  .catch((e) => ({ error: String(e && e.stack || e) }));
</script>`;
const server = createServer((req, res) => {
  const body = { "/": page, "/compile.js": code, "/tailwind.json": JSON.stringify(tailwind) }[
    req.url ?? ""
  ];
  if (body === undefined) return res.writeHead(404).end();
  const type =
    req.url === "/"
      ? "text/html"
      : req.url === "/tailwind.json"
        ? "application/json"
        : "text/javascript";
  res.writeHead(200, { "content-type": type }).end(body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();

const launch = async () => {
  if (process.env.PW_CHROMIUM) return chromium.launch({ executablePath: process.env.PW_CHROMIUM });
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ executablePath: "/opt/pw-browsers/chromium" }); // preinstalled build
  }
};
const browser = await launch();
let failed = false;
const check = (ok, what, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(detail)}`}`);
  if (!ok) failed = true;
};
try {
  const p = await browser.newPage();
  await p.goto(`http://127.0.0.1:${port}/`);
  const r = await p.evaluate(() => window.result);
  check(!r.error, "Chromium compiled from a FilesApi", r.error);
  check(inNode.used && inNode.absent, "used-classes mode in Node", inNode);
  if (!r.error) check(r.css === inNode.css, "the same CSS in Node and in Chromium", r.css?.length);
} finally {
  await browser.close();
  server.close();
}
process.exit(failed ? 1 : 0);
