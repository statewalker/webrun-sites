import type { FilesApi } from "@statewalker/webrun-files";
import { readText, writeText } from "@statewalker/webrun-files";
import type { PreprocessContext, RegisteredTransform } from "@statewalker/webrun-modules";
import { __unstable__loadDesignSystem, compile } from "tailwindcss";
import { TAILWIND_STYLESHEETS, TAILWIND_VERSION } from "./tailwind-stylesheets.js";

export { TAILWIND_VERSION };

/**
 * Reads one of tailwindcss's own stylesheets by its file name in the package (`index.css`,
 * `theme.css`, `preflight.css`, `utilities.css`): what `@import "tailwindcss"` and
 * `@import "tailwindcss/theme"` load.
 */
export type TailwindStylesheets = (name: string) => Promise<string>;

/** The stylesheets of the tailwindcss package in `files`, at `root` (its directory). */
export function tailwindStylesheetsFromFiles(files: FilesApi, root = "/"): TailwindStylesheets {
  return (name) => readText(files, joinPath(root, name));
}

/** The stylesheets of the tailwindcss package served at `base` (a CDN, the site's own origin). */
export function tailwindStylesheetsFromUrl(
  base: string | URL,
  fetchFn: typeof fetch = (...args) => fetch(...args),
): TailwindStylesheets {
  const dir = String(base).endsWith("/") ? String(base) : `${base}/`;
  return async (name) => {
    const url = new URL(name, dir);
    const res = await fetchFn(url.href);
    if (!res.ok) throw new Error(`webrun-tailwind: ${url.href}: ${res.status} ${res.statusText}`);
    return res.text();
  };
}

/** The stylesheets shipped with this package, those of tailwindcss {@link TAILWIND_VERSION}. */
export const bundledTailwindStylesheets: TailwindStylesheets = async (name) => {
  const text = TAILWIND_STYLESHEETS[name];
  if (text === undefined) throw new Error(`webrun-tailwind: no stylesheet tailwindcss/${name}`);
  return text;
};

/**
 * The strings in `sources` that could be utility classes (HTML, JSX, TypeScript, Markdown):
 * every token between whitespace, quotes, backticks, angle brackets, braces, `=`, `;` and `,`.
 * Tailwind ignores those that name no utility, so the list may be generous; a class it misses
 * is one built at run time (`"p-" + n`), which used-classes mode cannot see.
 */
export function findCandidates(sources: string[]): string[] {
  const out = new Set<string>();
  for (const text of sources)
    for (const tok of text.split(/[\s"'`<>{}=;,]+/))
      if (tok.length > 0 && tok.length < 120 && /^[!-~]+$/.test(tok) && /[a-z]/.test(tok))
        out.add(tok);
  return [...out];
}

export interface CompileTailwindOptions {
  /** The entry stylesheet (`@import "tailwindcss"; @theme { … }`). */
  css: string;
  /** Where tailwindcss's own stylesheets come from (default: those shipped with this package). */
  stylesheets?: TailwindStylesheets;
  /** The project's files, for the entry's own `@import "./x.css"`. */
  files?: FilesApi;
  /** The entry's directory in `files` (default `/`). */
  base?: string;
  /**
   * Used-classes mode: only the classes found in these texts (the theme's components, the
   * pages' HTML, cell modules) are generated. Without `sources` or `candidates` every utility
   * of the design system is.
   */
  sources?: string[];
  /** Class names to generate, besides those found in `sources`. */
  candidates?: string[];
}

/**
 * Compiles a Tailwind (v4) stylesheet in any runtime: Tailwind's stylesheets and the
 * project's `@import`s are read through `stylesheets` and `files`, never from a disk. With
 * `sources` (or `candidates`) only the classes they use are generated; without, every one.
 */
export async function compileTailwind(opts: CompileTailwindOptions): Promise<string> {
  const loadStylesheet = stylesheetLoader(
    opts.stylesheets ?? bundledTailwindStylesheets,
    opts.files,
  );
  const base = opts.base ?? "/";
  const used = opts.sources !== undefined || opts.candidates !== undefined;
  const candidates = used
    ? [...findCandidates(opts.sources ?? []), ...(opts.candidates ?? [])]
    : (await __unstable__loadDesignSystem(opts.css, { base, loadStylesheet }))
        .getClassList()
        .map(([name]) => name);
  const compiler = await compile(opts.css, { base, loadStylesheet });
  return compiler.build(candidates);
}

/** Tailwind's own files sit here in the paths `loadStylesheet` reports. */
const TW_DIR = "/node_modules/tailwindcss";

/**
 * A `loadStylesheet` for Tailwind's `compile()`: `tailwindcss` and `tailwindcss/<name>` (and
 * relative imports inside them) from `stylesheets`, every other import from `files`.
 */
function stylesheetLoader(stylesheets: TailwindStylesheets, files: FilesApi | undefined) {
  return async (
    id: string,
    base: string,
  ): Promise<{ path: string; base: string; content: string }> => {
    let path: string;
    if (id === "tailwindcss") path = `${TW_DIR}/index.css`;
    else if (id.startsWith("tailwindcss/")) {
      const rel = id.slice("tailwindcss/".length);
      path = `${TW_DIR}/${rel.endsWith(".css") ? rel : `${rel}.css`}`;
    } else path = joinPath(base, id);
    if (path.startsWith(`${TW_DIR}/`))
      return { path, base: TW_DIR, content: await stylesheets(path.slice(TW_DIR.length + 1)) };
    if (!files) throw new Error("webrun-tailwind: ctx.files required to resolve project @import");
    return { path, base: dirOf(path), content: await readText(files, path) };
  };
}

/** `rel` resolved against the directory `base` (POSIX paths; `..` and `.` folded). */
function joinPath(base: string, rel: string): string {
  const parts: string[] = [];
  for (const seg of `${rel.startsWith("/") ? "" : base}/${rel}`.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return `/${parts.join("/")}`;
}

const dirOf = (path: string) => path.replace(/\/[^/]*$/, "") || "/";

/** True when the source already pulls in Tailwind's full design system via the
 *  v4 `@import "tailwindcss"`. A source that uses only the legacy `@tailwind`
 *  directives yields a PARTIAL utility set, so we prepend the import (below). */
const HAS_TW_IMPORT = /^\s*@import\s+["']tailwindcss["']/m;

/** `~/x` id → its project-space path (`/x`); a plain path is returned as-is. */
function projectPath(id: string): string {
  return id.startsWith("~/") ? `/${id.slice(2)}` : id;
}

export interface TailwindTransformOptions {
  /** Where tailwindcss's own stylesheets come from (default: those shipped with this package). */
  stylesheets?: TailwindStylesheets;
}

/**
 * Generate the all-classes Tailwind (v4) stylesheet, HONORING the project entry's
 * own `@theme`/`@utility`/`@layer` customizations + sibling `@import`s (read through
 * `ctx.files`): the entry source drives the design system, then every known utility
 * name is compiled against it. The v4 `@import "tailwindcss"` is prepended when absent
 * so a legacy `@tailwind`-directive source still loads the full system.
 */
export async function generateTailwindCss(
  source: string,
  ctx: PreprocessContext,
  entryId: string,
  options: TailwindTransformOptions = {},
): Promise<string> {
  const css = HAS_TW_IMPORT.test(source) ? source : `@import "tailwindcss";\n${source}`;
  return compileTailwind({
    css,
    stylesheets: options.stylesheets,
    files: ctx.files,
    base: dirOf(projectPath(entryId)),
  });
}

/**
 * The Tailwind-specific cache dimension folded into the build's `skipTransform`
 * hash. The entry SOURCE is hashed separately by that closure, so this contributes
 * only the Tailwind VERSION: a Tailwind upgrade re-generates even when the entry bytes
 * are unchanged. Test seam: `$TW_CACHE_VER` (where the runtime has a `process`)
 * overrides the version.
 */
export function tailwindCacheKey(_source: string): string {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.TW_CACHE_VER ?? TAILWIND_VERSION;
}

/**
 * The build-only Tailwind transform: consumes a `tailwind-css` input and emits a
 * processed `.css` artifact (the generic all-classes stylesheet run through the
 * shared CSS transform for Lightning parity). Registered on the build's context
 * only — the request-time server has no such entry, so `tailwind-css` there falls
 * back to the plain `css` transform, unchanged.
 */
export function newTailwindTransform(options: TailwindTransformOptions = {}): RegisteredTransform {
  return {
    inType: "tailwind-css",
    outType: "css",
    async run(id: string, source: string, ctx: PreprocessContext) {
      const emittedId = ctx.policy.emittedPath(id);
      const genericCss = await generateTailwindCss(source, ctx, id, options);
      // Lightning parity pass with an identity specifier rewrite (the generic
      // stylesheet has no project @import/url specifiers to resolve).
      const out = await ctx.css.transform(
        { path: id, source: genericCss, cssModules: false },
        (s) => s,
      );
      await writeText(ctx.cache, emittedId, out.code);
      await writeText(ctx.cache, `${emittedId}.exports.json`, JSON.stringify(out.exports ?? {}));
      return { code: out.code, emittedId };
    },
  };
}
