# @statewalker/webrun-modules

## What it is

Run authored TypeScript/JavaScript apps **and the arbitrary npm modules they
import** in the browser (or Node) with **no runtime CDN dependency** — and with
**no install step**: packages are downloaded, resolved, and transformed **on
request**.

Given a TS/JS entry, `webrun-modules` resolves, downloads, and transforms the
dependency graph — from npm (or a CDN) **at resolve time only** — and serves the
transformed, browser-runnable ESM from a local
[`FilesApi`](https://www.npmjs.com/package/@statewalker/webrun-files) cache. Every
internal import is rewritten to a same-origin local URL, so nothing is fetched
from a third party at run time. The result is always a URL any module-compatible
runtime can `import` directly — no bespoke client loader.

It is **isomorphic**: the same code runs in a browser ServiceWorker and in Node —
the only difference is which `FilesApi` backend you inject.

## Why it exists

Running authored TypeScript and npm packages in a browser usually needs an
install step and a bundler before anything runs, or an import map pointing at a
public CDN, which then becomes a run-time dependency. This package does both jobs
on request instead: it fetches the package tarball from the registry, transforms
each file to ESM, and serves it from a cache you own. After the first request (or
after `prime`), nothing is fetched from a third party, and the cache works
offline.

The same server covers first-party code: it transpiles TS/TSX and rewrites bare
imports, so one `newModuleServer` does what otherwise takes a resolver, CDN
providers, a specifier-rewriting pass and a prefetch step (the
`site-builder-jspm-demo` app in this repository shows that alternative).

## How to use

### Install

```sh
pnpm add @statewalker/webrun-modules
```

### One entry point; the environment is set by the `FilesApi`

`@statewalker/webrun-modules` has one entry point (ESM, built to `dist/`; the
TypeScript sources ship in `src/`). The code uses no Node built-ins: it needs
`fetch`, `Request`/`Response` and a `FilesApi`, so it runs in Node, browsers,
ServiceWorkers, Deno, Bun and Workers.

Main exports: `newModuleServer`, `npmRegistrySource`, the transform factories
(`newDefaultTransform`, `newEsmTransform`, `newCjsTransform`,
`newDefaultCssTransform`, `newLightningCssTransform`), `detectFormat`, the
errors `ModuleResolveError` and `ModuleTransformError`, the CORS helpers, and
the utilities listed under Internals. The preprocess core used by
`@statewalker/webrun-modules-build` is exported too (`preprocessModule`,
`walkFrom`, `newTransformRegistry`, `newDefaultTransformRegistry`,
`detectInputType`, `makeKeepExtPolicy`, `resolveSpec`, and the
`PreprocessContext`, `RegisteredTransform` and `UrlPolicy` types).

Runtime dependencies: `@statewalker/webrun-files` and
`@statewalker/webrun-files-mem`, plus the third-party packages listed under
Internals. No peer dependencies. For a disk cache under Node, add
`@statewalker/webrun-files-node`.

### Resolve a package and serve it with `server.fetch`

```ts
import { newModuleServer, npmRegistrySource } from "@statewalker/webrun-modules";
import { NodeFilesApi } from "@statewalker/webrun-files-node";

const server = newModuleServer({
  cache: new NodeFilesApi({ rootDir: "./.modules-cache" }),
});

// Resolve an npm package (with optional subpath) to an importable URL:
const zod = await server.resolve({ pkg: "zod" });
// → { url: "/zod@3.23.8/lib/index.mjs", target: "browser" }

// Serve it — `server.fetch` is a standard Web handler, mountable anywhere:
Deno.serve(server.fetch);                                       // Deno
export default { fetch: server.fetch };                         // Bun / Cloudflare
self.addEventListener("fetch", (e) => e.respondWith(server.fetch(e.request))); // ServiceWorker
```

There is **no separate "install" call**. The first time a module URL is requested
— via `resolve`, `prime`, or a direct `fetch` — its package is downloaded and
transformed on demand, then cached. Requesting a URL for a package that isn't in
the cache yet just works:

```ts
// Nothing primed, nothing resolved — this single fetch downloads + transforms + serves:
const res = await server.fetch(new Request("http://host/ms@2.1.3/index.js"));
// → 200, content-type: text/javascript
```

### `prime` downloads a whole graph up front

To download and transform a whole dependency graph up front (e.g. before going
offline, or to warm a cache), use `prime`. It walks the entry's transitive graph,
transforms every module, and writes the lockfile:

```ts
await server.prime({ pkg: "react-dom", version: "^18" });
// entry + every transitive dep are now cached and importable with the network off.
```

### `listResources` lists what an entry needs; `listPackageFiles` lists what a package ships

Two questions, two methods:

```ts
// (1) Every module URL required to RUN an entry — the reachable graph (primes it).
const urls = await server.listResources({ pkg: "react" });
// → [ "/react@19.2.8/index.js",
//     "/react@19.2.8/cjs/react.production.js",
//     "/react@19.2.8/cjs/react.development.js" ]   ← the exact set of scripts to serve

// (2) Every FILE in a package — the full tarball contents (loads it if needed).
const files = await server.listPackageFiles({ pkg: "react" });
// → [ "LICENSE", "index.js", "jsx-runtime.js", "cjs/react.development.js", … ]  (27 files)
```

`listResources` is the minimal set (what the entry actually imports);
`listPackageFiles` is everything the package ships (including alternative entry
points like `react/jsx-runtime` the main entry never imports). To capture an app's
full needs, call `listResources` for each entry point you import and take the union.

To **download** everything for later offline/static serving, point the cache at a
real directory and prime — the transformed files land under `{rootDir}/t/{target}/`:

```ts
const server = newModuleServer({ cache: new NodeFilesApi({ rootDir: "./react-bundle" }) });
await server.prime({ pkg: "react" });
await server.prime({ pkg: "react", subpath: "jsx-runtime" }); // if you use JSX
// ./react-bundle/t/browser/react@19.2.8/… now holds the importable scripts.
```

### The same server serves your own TS/TSX

Point the server at a project `FilesApi` and it resolves local scripts the same
way — bare imports rewritten to `/{name}@{version}/…`, relative imports kept
relative, TS/JSX transpiled:

```ts
const server = newModuleServer({ cache, project: myProjectFiles });
const app = await server.resolve({ url: "/src/app.ts" }); // → importable URL
```

### Package specifiers: bare and `npm:`

An import names a package in one of two forms:

```ts
import React from "react";                          // bare
import { jsx } from "react/jsx-runtime";            // bare, with a subpath
import * as Plot from "npm:@observablehq/plot";     // npm:<name>
import { csvParse } from "npm:d3-dsv@3";            // npm:<name>@<range>
import "npm:@picocss/pico@2/css/pico.min.css";      // npm:<name>@<range>/<subpath>
```

`npm:<name>[@<range>][/<subpath>]` is the notation of Observable notebooks. Its range is
whatever comes between the name's `@` and the next `/`: a semver range, an exact version or
a dist-tag. The version a specifier resolves to is, in order:

1. the explicit range of an `npm:` specifier. A locked version serves it only when it
   satisfies the range; a dist-tag written there (`npm:d3@next`) is always looked up, so the
   import gets the version the tag names;
2. for a file of a package, the range its `package.json` gives the dependency (its own
   version for a self-reference);
3. otherwise the latest (or what `lock` pins).

The same rule holds for served modules' imports, CSS `@import`/`url()` and the `~deps`
proxies. A bare specifier never carries a version (`pkg@1` is a package named `pkg@1`, as
in Node), so bare imports behave as they did before the `npm:` form existed. A
host-provided name (`provided`) covers its `npm:` spelling too: `npm:react` and
`npm:react@18` bind to the host's `react`. A malformed `npm:` specifier (`npm:`,
`npm:@scope`, `npm:pkg@`) throws `malformed npm: specifier "<spec>"`.

Either form throws `invalid package specifier "<spec>"`, and the module importing it is
answered 500 with that reason, when the name or scope is empty or starts with `.` (`..`,
`.x`, `@../x`, `npm:..`), when the subpath has a `.`, `..` or empty segment (`react/../x`,
`react/./x`, `react/a//b`; one trailing `/`, as in `process/`, is fine), or when it holds a
backslash. Dots inside a name or a file name are ordinary: `lodash.debounce`, `@scope/a.b`,
`pkg/dist/x.min.js`. Relative specifiers (`./x`, `../y`) are not package specifiers and are
unaffected. The check is for names resolved as packages: a host-provided name is matched as
written first (`provided` may hold `@/lib`), and a custom `resolveEndpoint` gets any specifier;
their `~deps` proxy paths refuse only a `.` or `..` segment and a backslash.

### `newModuleServer` options

| Option      | Default                  | Purpose |
|-------------|--------------------------|---------|
| `cache`     | — (required)             | Injected `FilesApi` for the module cache. |
| `project`   | —                        | `FilesApi` of local project files to serve. |
| `sources`   | `[npmRegistrySource()]`  | Acquisition sources (npm tarball by default). |
| `transform` | `newDefaultTransform()`  | Per-file transform (ESM + CJS-interop). |
| `css`       | `newDefaultCssTransform()` | Per-file CSS transform (Lightning CSS). |
| `target`    | `"browser"`              | Selects `exports` conditions + cache key; `"node"` supported. |
| `lock`      | —                        | A `Lockfile` (pins versions); `prime` also writes one back. |
| `basePath`  | `"/"`                    | Mount prefix, e.g. `"/deps/v1/"`. |
| `depsPath`  | `""`                     | Prefix under `basePath` isolating external package URLs, e.g. `"deps/"`. |
| `depsFolder`| `"~deps"`                | Per-module-root folder holding dependency proxies (see below). A reserved path segment. |
| `provided`  | —                        | Names bound to live host instances (see [the `~deps` proxy layer](#every-external-reference-goes-through-one-deps-proxy-per-module-root)). |
| `globals`   | —                        | Extends/overrides the injectable free-global allowlist. |
| `resolveEndpoint` | —                  | Swaps the linker deciding how a bare specifier binds. |
| `cors`      | —                        | `true` → permissive CORS on every response; a record → exactly those headers. |
| `onMissingFile` | —                    | `(id) => string \| undefined` (sync or async): the source of a module file that does not exist. Absent, a missing file is a 404 and a manifest entry naming an unshipped file is rejected with the package and the target named. |

### The `ModuleServer` interface

```ts
interface ModuleServer {
  resolve(ref: ModuleRef, importer?: string): Promise<ResolvedModule>; // single ref → URL
  prime(entry: ModuleRef): Promise<ResolvedModule>;                    // warm the whole graph
  listResources(entry: ModuleRef): Promise<string[]>;                  // every URL the entry needs
  listPackageFiles(ref: ModuleRef): Promise<string[]>;                 // a package's full file list
  fetch(request: Request): Promise<Response>;                          // standard Web handler
  readonly lock: Lockfile;                                             // resolution map
}

type ModuleRef =
  | { pkg: string; version?: string; subpath?: string } // e.g. { pkg: "lodash-es", subpath: "merge" }
  | { url: string };                                     // a local project script
```

## Examples

### `target` picks browser or Node builds, cached separately

`target` selects which `package.json` `exports` conditions win and how Node
builtins are handled, and is part of the cache key (a browser build and a node
build of the same package never collide):

```ts
// Browser (default): node:* builtins → self-hosted @jspm/core polyfill URLs.
newModuleServer({ cache, target: "browser" });

// Node: node:* builtins stay external (real Node builtins).
newModuleServer({ cache, target: "node" });
```

### A lockfile pins versions

The resolution map is a `Lockfile` (`{ [name]: version }`). `prime` writes it to
the cache and returns it via `server.lock`. Supply it back as `lock` to pin
versions reproducibly — a partial lockfile pins only the names it lists:

```ts
const first = newModuleServer({ cache });
await first.prime({ pkg: "app" });
const lock = first.lock; // e.g. { app: "1.0.0", react: "18.3.1", … }

// Elsewhere / later: identical resolution, no re-solve.
const pinned = newModuleServer({ cache, lock });
```

### A custom `Source` loads packages from your own registry

A `Source` turns a reference into a package's files + manifest. The default is
`npmRegistrySource()`; provide your own (or several — the first whose `matches`
returns true wins):

```ts
import type { Source } from "@statewalker/webrun-modules";
import { MemFilesApi } from "@statewalker/webrun-files-mem";

const myRegistry: Source = {
  matches: (ref) => "pkg" in ref,
  async load(ref) {
    // fetch + unpack however you like; return the package tree + manifest
    const files = new MemFilesApi();
    // … write files …
    return { name: ref.pkg, version: "1.0.0", files, manifest: { name: ref.pkg, version: "1.0.0" } };
  },
};

newModuleServer({ cache, sources: [myRegistry, npmRegistrySource()] });
```

`npmRegistrySource(options?)` accepts `{ registryUrl, fetch, createFiles }` — pass
a custom `fetch` (e.g. to add auth or point at a private registry) or a private
registry URL.

### A custom `Transform` replaces the JS pipeline

The default transform (`newDefaultTransform()`) dispatches per file: ESM/TS/JSX go
through `newEsmTransform()`, CommonJS through `newCjsTransform()`. Swap in your own
`Transform` — it receives one file and a `rewrite(specifier) => url | undefined`
callback and returns browser-runnable ESM:

```ts
import { newDefaultTransform, detectFormat } from "@statewalker/webrun-modules";
import type { Transform } from "@statewalker/webrun-modules";

const myTransform: Transform = {
  async transform(file, rewrite) {
    // file = { path, source, format: "esm" | "cjs" | "ts" | "tsx" }
    // call rewrite(spec) for each import specifier to get its local URL.
    // `undefined` means the specifier cannot be placed: do not link it. A CJS
    // transform leaves it out of its require map so `require` throws at the CALL
    // site (see the optional-`require` note under Limitations); an ESM transform
    // has no call site to throw at, so it keeps the original specifier and lets
    // the link fail loudly.
    return /* transformed ESM */ file.source;
  },
};

newModuleServer({ cache, transform: myTransform });
```

`detectFormat(path, source, manifest?)` returns the `SourceFormat` the default
transform would infer.

### Serve a whole site: module server plus `SiteBuilder`

Because the server transpiles first-party TS/TSX **and** resolves the npm deps,
one `newModuleServer` replaces an entire `@jspm/generator`-based pipeline
(resolver + CDN providers + `es-module-lexer` rewrite + recursive prefetch +
`/external` mount). Put your source in a `project` `FilesApi`, mount `server.fetch`
under a site, and run server modules through the existing server-runner:

```ts
import { newModuleServer } from "@statewalker/webrun-modules";
import { SiteBuilder } from "@statewalker/webrun-site-builder";
import { newServerRunner } from "@statewalker/webrun-site-host";

const server = newModuleServer({ cache, project: myAppFiles, target: "browser" });

new SiteBuilder()
  .setEndpoint("/", server.fetch)                                  // html + transpiled TSX + deps
  .setEndpoint("/api", newServerRunner(serverEntryUrl, () => baseUrl)) // run server modules
  .build();
```

[`examples/site-pipeline.ts`](./examples/site-pipeline.ts) runs the whole thing
(JSX/TSX transpiled, `import "react"` rewritten to a same-origin URL, `react` +
`react/jsx-runtime` resolved, `listResources` = the exact scripts to serve).
**Note:** the server resolves a bare `import "react"` to *latest* unless a version
is pinned — seed `lock` (e.g. `{ react: "18.3.1" }`) to honor a project's
`package.json` versions reproducibly.

### Runnable examples in the repository

Five runnable examples live in [`examples/`](./examples) in the repository; they
are not part of the npm package. Each has a package script, and all hit the live
npm registry, so they need network on first run. Run them from a checkout after
`pnpm install`:

```sh
pnpm --filter @statewalker/webrun-modules example              # full-cycle (alias)
pnpm --filter @statewalker/webrun-modules example:full-cycle   # examples/full-cycle.ts
pnpm --filter @statewalker/webrun-modules example:server       # examples/http-server.ts (unpkg-like)
pnpm --filter @statewalker/webrun-modules example:tsx-page     # examples/tsx-page.ts (a React page in a browser)
pnpm --filter @statewalker/webrun-modules example:site         # examples/site-pipeline.ts
pnpm --filter @statewalker/webrun-modules example:verify       # examples/verify-deps-layout.ts
```

(From inside the package directory you can drop the `--filter …` prefix:
`pnpm example:server`.)

[`examples/full-cycle.ts`](./examples/full-cycle.ts) demonstrates the entire
cycle against the live npm registry — lazy download-on-request, `resolve`,
`prime`, executing a served module, `?raw`, and the lockfile.

#### An unpkg-like HTTP service

Because `server.fetch` is a standard Web handler, exposing an unpkg-style endpoint
is a thin wrapper — mount it on any host and add the one convenience of
redirecting a bare/ranged spec to its pinned, versioned URL.
[`examples/http-server.ts`](./examples/http-server.ts) is a complete, dependency-
free Node server that does exactly this:

```sh
pnpm --filter @statewalker/webrun-modules example:server
# then:
curl -L localhost:8787/lodash-es@4/merge   # 302 → /lodash-es@4.18.1/merge.js → importable ESM
curl -L localhost:8787/debug               # 302 → /debug@4.4.3/src/browser.js
curl 'localhost:8787/react?meta'           # JSON: react's full file list
curl 'localhost:8787/react?graph'          # JSON: every module URL needed to run react
curl 'localhost:8787/react@19.2.8/package.json'   # non-JS files served raw (application/json)
```

For a given package it returns an importable JS module with every dependency
already resolved to a same-origin URL — e.g. requesting `lodash-es@4/merge` serves
`merge.js` whose `import "./_baseMerge.js"` / `import "./_createAssigner.js"` all
point back at the same server. Use it straight from a browser:

```html
<script type="module">
  import merge from "http://localhost:8787/lodash-es@4/merge";
  console.log(merge({ a: 1 }, { b: 2 }));
</script>
```

#### A TSX page in a browser, with no install and no build

[`examples/tsx-page.ts`](./examples/tsx-page.ts) serves an interactive React page
whose source is `.tsx`, with no `npm install react` and no bundler anywhere in the
loop:

```sh
pnpm --filter @statewalker/webrun-modules example:tsx-page
# → open http://localhost:8788
```

The authored project is four files (`index.html`, `main.tsx`, `App.tsx`,
`styles.css`) held in a `MemFilesApi`. The HTML links the TSX directly —

```html
<div id="root"></div>
<script type="module" src="./main.tsx"></script>
```

— and everything after that is `server.fetch`. The browser asks for `/~/main.tsx`;
the server strips the types, compiles the JSX, rewrites `react` and
`react-dom/client` to same-origin URLs, and pulls those packages from the npm
registry into a temp cache on the way. `App.tsx`'s `import "./styles.css"` becomes
`./styles.css?module` — Lightning CSS flattens the nesting and the server returns a
small ESM module that injects a `<style>` tag. The example also prints, on boot,
what the browser is about to receive (the rewritten specifiers, and
`listResources` — the exact script set), so it demonstrates the claim headlessly
too.

**Caveat:** a file's transformed output is cached under its path and reused, so
editing a source file does not invalidate it — a reload still serves the old
module. The example takes a fresh temp cache per run, so restarting it suffices; a
watch-mode dev loop would need the cached artifact evicted on change.

## Internals

### Acquire, resolve, transform: one file in, one ESM file out

- **Acquire** — the default `Source` fetches the npm registry tarball, untars it
  in memory (pure-JS, isomorphic), and caches every file.
- **Resolve** — versions resolve against the registry with whole-name dedupe (one
  version per package where semver allows; incompatible ranges are kept side by
  side). `package.json` `exports`/`imports` conditions are honored for the target;
  Node builtins map to `@jspm/core` polyfills (browser) or stay external (node).
  The resolution map is persisted as a lockfile.
- **Transform** — each file becomes browser-runnable ESM one-to-one. ESM/TS/JSX is
  transpiled and its specifiers rewritten in place; CommonJS is wrapped so the ESM
  module graph itself provides `require` (synchronously, backed by the eagerly
  primed graph). A CJS module's body runs inside a deferred `__cjsExec()` factory
  rather than at module-evaluation time, which keeps CJS's lazy ordering: a
  circular `require` re-enters that factory and receives the exports published so
  far, exactly as Node does. That is what makes the common cycle idiom — assign
  `module.exports`, *then* require your partner — work for packages that rely on
  it, semver among them. A transformed CJS module therefore carries one extra
  export, `__cjsExec`, visible in its namespace object. Internal imports are
  rewritten as **relative** URLs, so cached bytes are portable across mount
  prefixes.

### What `fetch` returns for each kind of path

`server.fetch(request)` is a plain `(Request) => Promise<Response>`:

- JS/TS module files are transformed and served as `text/javascript`;
- `.css` files are processed (see [CSS](#css-is-processed-with-lightning-css-not-passed-through)) — a bare `.css` URL serves
  processed `text/css`; `?module` serves a JS wrapper;
- other non-module files (`package.json`, `README.md`, …) are served **raw**,
  untransformed, with a content-type guessed from the extension
  (`application/json`, `text/markdown`, …);
- append `?raw` to get the raw bytes of *any* file as `application/octet-stream`;
- an unresolvable path returns a `404` `Response` (never throws) — including a
  path that names a directory, or a file the package does not ship;
- a file that IS there but cannot be processed — most often because one of its
  imports fails to resolve — returns a `500` whose body is the reason
  (`ModuleResolveError: Cannot resolve {"pkg":"astro:data-layer-content"}: registry
  404 …`). "Not found" and "found, but broken" are different answers, and a
  browser reports the second only as `Failed to fetch dynamically imported
  module`, so the body is the one place the cause is visible.

Mount it under any `basePath` (returned URLs carry the prefix; the cached bytes
stay portable, because internal imports are rewritten as **relative** URLs):

```ts
const server = newModuleServer({ cache, basePath: "/deps/v1/" });
const r = await server.resolve({ pkg: "zod" }); // → { url: "/deps/v1/zod@3.23.8/lib/index.mjs" }
```

### CORS headers must cover redirects too

A browser fetches a module script in CORS mode even for a plain `import`, and
follows redirects in that same mode — so a cross-origin consumer needs the headers
on the **whole chain**, not just the response carrying the code. `cors: true`
merges a permissive set (`*`, GET/HEAD/OPTIONS) onto every response `fetch`
returns, 302s and 404s included, and answers `OPTIONS` with 204. A record supplies
exactly those headers instead; omitted, nothing is added.

```ts
const server = newModuleServer({ cache, cors: true });
```

If you add your own routes *around* `server.fetch` — redirects, an index page —
cover them with the exported `corsHeaders(cors)` and `withHeaders(response,
headers)` rather than a hand-rolled copy. [`examples/http-server.ts`](./examples/http-server.ts)
does exactly that for its unpkg-style 302s.

CORS is only half of it: the **importing page** must also allow this origin in its
own `script-src` CSP directive, or the import is blocked before a request is ever
made — a failure that looks like the server's fault but never reaches it.

### CSS is processed with Lightning CSS, not passed through

`.css` files are processed, not just passed through — by default with
[Lightning CSS](https://lightningcss.dev/) (nesting flattened, vendor-prefixed
against a fixed, conservative modern-browser baseline). `newLightningCssTransform()`
takes no arguments — it is not configurable. To customize processing (different
targets, a different engine, Sass, PostCSS, …), implement your own `CssTransform`
and pass it as the `css` option; the pluggable seam is the override point:

```ts
import { newDefaultCssTransform } from "@statewalker/webrun-modules";
import type { CssTransform } from "@statewalker/webrun-modules";

const myCss: CssTransform = {
  async transform(file, rewrite) {
    // file = { path, source, cssModules }; call rewrite(spec) per @import/url()
    return /* processed CSS */ { code: file.source, exports: {} };
  },
};

newModuleServer({ cache, css: myCss }); // default is newDefaultCssTransform() (Lightning CSS)
```

Two ways to consume a stylesheet:

- **`import "./x.css"` or `import "some-pkg/x.css"` from JS/TS** — both
  relative and bare specifiers resolve to `x.css?module`, a JS module that
  injects a `<style>` element on import and default-exports the CSS text (or,
  for `*.module.css`, the **CSS Modules class map** — `{ localName:
  scopedName }`, empty object when the file has no class selectors to scope).
  A bare specifier resolves directly to its pinned package URL — like CSS's
  own `@import`/`url()` resolution, it never goes through the `~deps` proxy
  layer. The `<style>` injection is guarded by `typeof document !== "undefined"`,
  so the same module evaluates cleanly under `target: "node"` (no DOM, no
  throw) — it just skips the injection and still returns the default export.
- **a bare `.css` URL** (no `?module`) — serves the processed stylesheet as
  `text/css`, for a `<link rel="stylesheet">`.

`@import` and `url(...)` targets are rewritten to same-origin URLs exactly like
JS imports (direct to a pinned package URL for bare specifiers — CSS never
goes through the `~deps` proxy layer, since it has no imperative bindings to
proxy) and are joined by `listResources`/`prime`.

**Out of scope:** Tailwind JIT (precompile Tailwind to plain CSS before
serving), CSS-in-JS, Sass/PostCSS (bring your own via the `CssTransform` seam
above), and CSS source maps (`CssTransformResult` has a `map` field,
but the default transform leaves it unset).

### 404 means not found; 500 means found but broken

- `ModuleResolveError { ref, reason }` — a package / version / subpath can't be
  resolved. From `fetch` this is a `404` when the REQUESTED path is what could not
  be resolved, and a `500` carrying the reason when the requested file exists and
  one of its imports could not be — including a specifier no registry can serve,
  such as a bundler's virtual module (`astro:data-layer-content`).
- `ModuleTransformError { path, reason }` — a file can't be transformed to runnable
  ESM (a `500` carrying the reason).

### Every external reference goes through one `~deps` proxy per module root

Every external/free-global reference a module makes is rewritten to import a
small **proxy** from that module's own deps folder — `~deps/{specifier}/index.js`
for a package, `~deps/{specifier}.js` for a subpath, `~deps/~globals.js` for free
globals. An `npm:` specifier without a range shares the bare specifier's proxy
(`npm:react` → `~deps/react/index.js`); one with a range gets a folder per range
(`npm:d3-dsv@3` → `~deps/d3-dsv@3/index.js`), so two ranges of one package never
collide. A range's characters outside `[A-Za-z0-9.~*+-]` are written as `_<hex>`
(`npm:p@^1.2` → `~deps/p@_5e1.2/index.js`), so no URL layer re-encodes the path. Each module has exactly one such folder, at its root: the project root
for authored sources, and `{name}@{version}/` for an npm package. So every file
of a module resolves `react` through the one file `~deps/react/index.js`,
however deep in the tree it sits.

The folder's name is the `depsFolder` option (on both `newModuleServer` and
`newProjectBuild` from `@statewalker/webrun-modules-build`, default `"~deps"`); it must be a single path segment. Whatever
you name it becomes a **reserved path segment for the whole project**: any id with
`/{depsFolder}/` anywhere in it is treated as generated — the walk skips analyzing
it once its emitted artifact is in the cache, and the server answers 404 for one
that is *not* in the cache rather than transforming it as a source. A real
source directory of that name — `src/vendor/` under `depsFolder: "vendor"` — is
therefore silently unreachable, so pick a name your sources do not use.

A proxy for a `local`/`cdn` binding re-exports its endpoint **wholesale**
(`export *`), not merely the names its importers happened to ask for. One proxy is
shared by every file of its module root, but on the request-time path those files
are transformed one at a time — and a client links the proxy URL as soon as the
first of them is linked, then never refetches it. A surface narrowed to the
importers seen so far would break every later importer needing anything more, and
would make the emitted body depend on transform order.

`export *` carries no `default`, so the default needs its own line — and that line
is keyed to the **endpoint**, not to the importers: it is emitted exactly when the
endpoint has a default to give. A CJS endpoint always does (its translation emits
one for the `module.exports` object); an ESM endpoint is analyzed. Emitting a
`default` the endpoint lacks would be a link error breaking *every* importer of the
proxy, not only the one that asked. The one case that cannot be settled this way is
a `cdn` endpoint, an opaque external URL nothing here can read — that line stays
keyed to the importer shape.

That concentration is the point. The proxy is the seam at which a dependency can
be substituted — for a host-provided singleton, a pinned build, a patched copy —
and one predictable file per module is a seam you can actually operate on. The
module's own bytes stay portable either way: the same relative imports whether the
target is `local`, `host`, or `cdn`, with the proxy resolving the binding:

- **`provided`** — names bound to **live host instances** (e.g. the page's own
  `react`, or an app-defined class used as a `Map` key elsewhere) instead of a
  downloaded copy. Pass a plain `Record<string, unknown>` (copied into the
  shared registry at construction) or a live `HostRegistry` (`newHostRegistry()`)
  — passing the instance itself means `.set(name, value)` calls made **after**
  construction (late registration) are still visible, because the server treats
  that instance as `globalThis.__webrunHostRegistry`. Every proxy for a provided
  name reads `globalThis.__webrunHostRegistry.get(name)`, so all importers of
  `react` (or any provided key, including a class used as an adapter-map key)
  observe the **same reference** — real object identity, not a copy.
  A provided name also wins over a Node builtin: registering `node:crypto` (or
  `crypto`; either spelling covers both imports) replaces the `@jspm/core`
  polyfill for that one module (a host that needs
  more than the polyfill offers, e.g. `crypto.timingSafeEqual`, supplies its
  own); builtins it does not register keep the polyfill.
  *Caveat:* a live `HostRegistry` installs **itself** as the single realm-global
  registry, so in a multi-`newModuleServer` **Node** process the last one wins;
  single-realm browser use is the intended case.
- **`globals`** — extends/overrides the injectable free-variable allowlist
  (`process`, `Buffer`, `global`, `globalThis`, `__dirname`, `__filename` by
  default). A free variable *not* on the allowlist (e.g. `console`) is left as a
  native reference, never proxied. The module root's `~globals.js` exports the
  **whole allowlist**, not just the globals its transformed files happen to use so
  far — for the same reason a dependency proxy re-exports wholesale: it is shared,
  a client links it on the first importer, and a later file must not find a name
  missing.
- **`resolveEndpoint`** — swaps the linker that decides how a non-provided bare
  specifier binds: `local` (same-origin, served from this server's own cache —
  the default, and the **only** kind the default resolver ever emits: no
  runtime CDN dependency), `host` (provided names), `cdn` (an external URL), or
  `inline` (bundled source verbatim). Supply your own `EndpointResolver` to opt
  into `cdn`/`inline` — swapping it changes only the generated proxy bodies, the
  module's own imports never change.

### What does not work, and how it fails

- **Computed `require(expr)`** across package boundaries can't be pre-resolved and
  throws at execution time — the boundary where an `esbuild-wasm` bundle fallback
  would take over.
- **An optional `require`** — `try { x = require("maybe") } catch {}` — works: a
  bare specifier with nothing importable behind it is left out of the require map,
  so the `require` throws at its call site the way Node's `MODULE_NOT_FOUND` does,
  and the `catch` runs. A *static ESM* `import` of a missing module has no call
  site to throw at and still fails loudly at link.
- **A CJS package's named exports are only the ones `cjs-module-lexer` can see
  statically.** Where a package assigns its exports in a way the lexer cannot
  follow, the module surfaces as `default` alone and the API is reached through it
  (`(await import(url)).default.transform`) — ordinary CJS interop, not a failure.
  `esbuild-wasm` is one such package.
- **A package that depends on a bundler's virtual modules can't be served.**
  Specifiers like `astro:data-layer-content` or `virtual:…` are invented by a
  bundler plugin at build time and exist in no registry, so they cannot be
  resolved — and every specifier is resolved eagerly at transform time, dynamic
  `import()` included, which is what makes `prime` able to cache a whole graph for
  offline use. A file reaching for one therefore fails with a `500` naming it, even
  where the source wraps it in `try { await import(…) } catch {}`. That is
  deliberate: the alternative silently produces a graph that is only partly
  resolvable.
- **Node-only packages don't become browser-runnable.** Resolving and transforming
  a package is not the same as it working: `esbuild`, for instance, reads
  `process.versions.node` at load and drives a native binary over
  `child_process`, so it loads and then fails. Prefer a package with a browser
  build (`esbuild-wasm` over `esbuild`); `target: "browser"` picks the `browser`
  condition when the package ships one.
- Dedupe is greedy (first-resolved version wins per name), not a full constraint
  hoist.
- **Free Node globals under `target: "browser"`** (`process.env.NODE_ENV` and
  friends) are solved via the `~deps` proxy layer below — no page-side `define`
  needed.
- **A require cycle that crosses the ESM/CJS boundary** is not supported: the CJS
  side reads a binding of a partner that is still evaluating, and ESM has no
  partially-initialized view to hand back the way CJS's `module.exports` does. It
  fails with `Cannot access '…' before initialization`. Cycles *between* CJS
  modules do work — see [Acquire, resolve, transform](#acquire-resolve-transform-one-file-in-one-esm-file-out).
- Bundling/copying the resolved graph into a distributable tree, `.d.ts` type
  serving, package lifecycle scripts, and HMR are out of scope.
- **`import * as X` of a host-provided module gets the keys the server's
  registry entry has when the proxy is emitted.** ESM cannot `export *` from a
  runtime object, so the proxy exports one binding per own enumerable key of the
  instance the server sees (plus `default`, the instance itself). The values are
  still read live in the importing realm; only the key list is fixed at emit time.
  So a `provided` entry registered as a `{}` placeholder — or set on a live
  `HostRegistry` after the proxy was first served — yields a namespace with only
  `default`, and `X.deepEqual(…)` fails with `TypeError: X.deepEqual is not a
  function`. Register the real object, or one with the same keys, in the server's
  realm. Ordinary (non-provided) npm/local deps have no such limit — `export *`
  re-exports the real module.

### Utilities

Also exported: `untarTgz(bytes)` (isomorphic npm-tarball unpacker),
`parseSpecifier(spec)` (bare or `npm:` specifier → `{ pkg, version?, subpath? }`,
scope-aware; `version` only from an `npm:` range, see
[Package specifiers](#package-specifiers-bare-and-npm)),
`relativeUrl(fromId, toId)`, and the two CORS helpers `corsHeaders(cors)` /
`withHeaders(response, headers)` described under [CORS](#cors-headers-must-cover-redirects-too).

### Dependencies, and what each one is for

- `@statewalker/webrun-files`, `@statewalker/webrun-files-mem` — the `FilesApi`
  interface and the in-memory tree that unpacked tarballs are held in.
- `fflate` — gunzip for npm tarballs (`untarTgz`); pure JS, so it runs everywhere.
- `semver` — resolves version ranges against registry metadata.
- `resolve.exports` — applies `package.json` `exports`/`imports` conditions for the target.
- `sucrase` — strips TS and compiles JSX (`toJs`). It keeps line numbers.
- `acorn`, `acorn-globals`, `cjs-module-lexer` — parse modules, find free
  globals, and find CommonJS named exports.
- `lightningcss-wasm` — the default CSS transform (WASM, so it also runs in a browser).

`npm-package-arg` and `@jspm/core` are declared as dependencies but not imported
by the code: `@jspm/core` is fetched from the registry like any other package
when a browser build needs a Node built-in polyfill.

## License

MIT
