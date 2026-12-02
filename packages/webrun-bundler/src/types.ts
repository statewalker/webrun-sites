import type { FilesApi } from "@statewalker/webrun-files";
import type { BuildOptions, build, Message, Metafile, transform } from "esbuild-wasm";

/**
 * The esbuild API the bundler calls: `esbuild-wasm` (initialized, in browsers and
 * workers) or native `esbuild` on Node. Only `build` and `transform` are used, and
 * every file reaches esbuild through the bundler's plugin: esbuild never touches a
 * file system itself.
 */
export interface Esbuild {
  build: typeof build;
  transform: typeof transform;
}

/** The fields of a `package.json` the resolver reads. */
export interface PackageManifest {
  name?: string;
  version?: string;
  exports?: unknown;
  imports?: unknown;
  main?: string;
  module?: string;
  browser?: unknown;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
}

/**
 * A tree of files the bundler reads: the project, or one npm package. Its files get
 * ids `<prefix><path>` (`~/src/app.ts`, `npm:react@18.3.1/index.js`); the ids are what
 * the source maps name, so every bundled line traces back to the user's file or to the
 * package it came from.
 */
export interface Mount {
  /** `~` for the project, `npm:<name>@<version>` for a package. */
  prefix: string;
  files: FilesApi;
  /** The tree's directory in `files` (`/` for a package of its own, `/node_modules/x`). */
  root: string;
  /** Its `package.json`, when it has one. */
  manifest?: PackageManifest;
}

/** Where an import comes from: a file of a mount. */
export interface Importer {
  mount: Mount;
  /** The importing file's path in `mount.files` (root included). */
  path: string;
}

/**
 * Finds the npm packages bare specifiers name: in `node_modules` folders of a FilesApi
 * (`nodeModulesPackages`), fetched from a registry on demand (`npmPackages`), or both
 * (`chainPackages`).
 */
export interface PackageStore {
  /**
   * The package `name` as `importer` sees it; `undefined` when it has none. `range` is the
   * version an `npm:<name>@<range>` specifier asks for (a semver range, a version or a
   * dist-tag): it wins over whatever the store would otherwise pick. Bare specifiers give none.
   */
  get(name: string, importer: Importer, range?: string): Promise<Mount | undefined>;
}

/** A specifier left to the runtime (`cloudflare:workers`, `node:fs`): a string ending in `*` is a prefix. */
export type ExternalPattern = string | RegExp;

export interface BundleOptions {
  /** `esbuild-wasm` (or native `esbuild` on Node). */
  esbuild: Esbuild;
  /** The project's files. */
  files: FilesApi;
  /** The project's directory in `files` (default `/`). */
  root?: string;
  /** The entry module, a path in the project (`/src/index.ts`). Give this or `entries`. */
  entry?: string;
  /**
   * Several entry modules bundled in one run: project paths (each output named after its
   * file, `/src/page-a.ts` → `page-a.js`) or a record of output names to paths
   * (`{ "pages/a": "/src/a.ts" }` → `pages/a.js`). With `splitting` (the default), modules
   * two or more entries import go to shared chunks (`chunk-<hash>.js`) that the entries
   * import relatively, so each is written once. Read the outputs from `files`.
   */
  entries?: string[] | Record<string, string>;
  /**
   * Shared chunks across `entries` (esbuild `splitting`; default `true`, ESM only). With
   * `false` each entry is a self-contained bundle.
   */
  splitting?: boolean;
  /** Where bare specifiers go (default: `node_modules` folders of `files`). */
  packages?: PackageStore;
  /** Specifiers kept as imports for the runtime. `http(s):` and `data:` URLs always are. */
  external?: ExternalPattern[];
  /**
   * Modules the host supplies, by specifier (`cloudflare:workers`, `node:buffer`): their
   * JavaScript source, or `undefined` to resolve the specifier as usual. They come before
   * `external`. Their own imports resolve from the project's root; they name themselves
   * `virtual:<specifier>` in the source map.
   */
  modules?: Record<string, string> | ((specifier: string) => string | undefined);
  /**
   * Modules whose exports replace the globals of the same name in every bundled file
   * (esbuild `inject`): specifiers or project paths, resolved like imports (`modules` too).
   */
  inject?: string[];
  /**
   * `package.json` `exports` conditions besides `import`/`require` and `default`
   * (default `["browser"]`; a workerd target takes `["workerd", "worker", "browser"]`).
   */
  conditions?: string[];
  /** Output format (default `esm`). */
  format?: "esm" | "iife" | "cjs";
  /** esbuild platform (default `browser`): sets `process.env.NODE_ENV` handling and the like. */
  platform?: "browser" | "node" | "neutral";
  /** Language target (default `es2022`). */
  target?: string | string[];
  /**
   * Lower `async`/`await`, async generators and `for await` to generators, so that each
   * `await` resumes through `Promise.prototype.then` (an AsyncLocalStorage polyfill can then
   * carry its context through it). Source maps follow the lowered code.
   */
  lowerAwait?: boolean;
  minify?: boolean;
  define?: Record<string, string>;
  /**
   * Name of the output file: the map is linked as `<outfile>.map` (default `bundle.js`).
   * With `entries`, outputs are named after the entries instead.
   */
  outfile?: string;
  /** `external` (default): `code` links `<outfile>.map`, which `map` holds; `inline`: `code` carries it too. */
  sourcemap?: "external" | "inline" | false;
  /** Other esbuild options, applied last (the bundler's plugin and source maps stay). */
  esbuildOptions?: Partial<BuildOptions>;
}

/** A source map (version 3). */
export interface SourceMap {
  version: 3;
  file?: string;
  sources: string[];
  sourcesContent?: (string | null)[];
  names: string[];
  mappings: string;
  sourceRoot?: string;
}

/** One output file of a bundle: an entry's module or a shared chunk. */
export interface BundleFile {
  /** Its path relative to the other outputs (`page-a.js`, `chunk-5FQ3DLJ2.js`). */
  path: string;
  /** The entry it is the output of (as given); `undefined` for a shared chunk. */
  entry?: string;
  /** Its code, linking `<path>.map` (or carrying the map inline, as `sourcemap` says). */
  code: string;
  /** Its source map (empty with `sourcemap: false`). */
  map: SourceMap;
}

export interface BundleResult {
  /** The (first) entry's code; with `entries`, read `files`. */
  code: string;
  /** The bundle's source map: sources are file ids (`~/src/app.ts`, `npm:pkg@1.0.0/src/x.ts`). */
  map: SourceMap;
  /**
   * Every output: the entries in the order given, then the shared chunks. A single `entry`
   * gives one file, named `outfile`, whose code and map are `code` and `map`.
   */
  files: BundleFile[];
  metafile: Metafile;
  warnings: Message[];
}

export interface TranspileOptions {
  esbuild: Esbuild;
  /** The file's id or path: names it in the source map and picks the loader by extension. */
  path: string;
  format?: "esm" | "iife" | "cjs";
  target?: string | string[];
  lowerAwait?: boolean;
  minify?: boolean;
  define?: Record<string, string>;
  sourcemap?: "external" | "inline";
}

export interface TranspileResult {
  code: string;
  map: SourceMap;
  warnings: Message[];
}
