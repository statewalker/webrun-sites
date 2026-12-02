# @statewalker/webrun-bundler

## 0.4.2

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: dist/index.d.mts, dist/index.d.mts.map, dist/index.mjs, dist/index.mjs.map
- Updated dependencies
  - @statewalker/webrun-modules@0.5.2

## 0.4.1

### Patch Changes

- 93ce727: Package specifiers (bare and `npm:`) whose name or scope is empty or starts with `.` (`..`, `@../x`, `npm:..`), whose subpath has a `.`, `..` or empty segment (`react/../../x`), or that hold a backslash are a resolve error, `invalid package specifier "<spec>"`, instead of a walk outside `node_modules`.
- Updated dependencies [93ce727]
  - @statewalker/webrun-modules@0.5.1

## 0.4.0

### Minor Changes

- 81367b9: `npm:<name>[@<range>][/<subpath>]` specifiers (Observable's notation) bundle like bare ones. `PackageStore.get(name, importer, range?)` receives the explicit range: `npmPackages` loads it over the importer's manifest, `nodeModulesPackages` passes over an installed copy that does not satisfy it (so `chainPackages` falls through to the registry), and `chainPackages` passes it on. A malformed `npm:` specifier is a resolve error naming it.

### Patch Changes

- Updated dependencies [81367b9]
  - @statewalker/webrun-modules@0.5.0

## 0.3.0

### Minor Changes

- b4d6a0a: `bundle({ entries })` bundles several entries in one run; with `splitting` (the default) their shared modules go to `chunk-<hash>.js` files the entries import relatively, and every output (entries, then chunks, each with its map) is in the result's new `files`.

## 0.2.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules crosses a breaking line

### Patch Changes

- Updated dependencies [e45095a]
- Updated dependencies [8c72b59]
- Updated dependencies [908c8a4]
  - @statewalker/webrun-modules@0.4.0

## 0.1.2

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: src/bundle.test.ts

## 0.1.1

### Patch Changes

- 176e41c: A `.js` file under a `"type": "module"` package.json is bundled as Node treats it: its imports of CommonJS modules get Node's interop (the default import is `module.exports`, even with `__esModule`). tslib 2.3's `modules/index.js` needs it; React apps depending on it failed to hydrate. New option `sourcemap: false`: no map is built (a large bundle's map, with every source's content, can take more memory than the bundle); `map` is then empty and `warnings` are still returned. With `sourcemap: false`, the inputs' own source maps are no longer read and inlined into what esbuild parses (EmDash's server bundle: 58.9 → 27.0 MB of input).

## 0.1.0

### Minor Changes

- 9a3f1d4: New package: a transpiler, resolver and bundler on esbuild-wasm that reads every file through a FilesApi (never node:fs), finds packages in node_modules folders or fetches them from the npm registry, and keeps an unbroken source map from each bundled line to the user's file or the npm package's original source (packages' own maps are composed in). `await` lowering is an option.
