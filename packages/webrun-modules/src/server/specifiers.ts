/**
 * Split a package specifier into package name, version range and subpath (scope-aware).
 *
 * Two forms: bare (`react`, `@a/b/c.js`), which never carries a version (`pkg@1` is a
 * package named `pkg@1`, as Node reads it), and `npm:<name>[@<range>][/<subpath>]`, the
 * notation of Observable notebooks (`npm:d3-dsv@3`, `npm:@observablehq/plot`), whose range
 * is whatever comes between the name's `@` and the next `/` (a semver range, a version or
 * a dist-tag). A malformed `npm:` specifier throws.
 *
 * Either form throws `invalid package specifier "<spec>"` for a name or scope starting with
 * `.` (`.`, `..`, `.x`, `@../x`), a subpath holding a `.` or `..` segment or an empty one
 * (`react/../x`, `react/./x`, `react/a//b`; one trailing `/` is allowed, `process/`), and a
 * backslash anywhere: none of them names a package, and joined to a folder they would leave it.
 */
export function parseSpecifier(spec: string): { pkg: string; version?: string; subpath?: string } {
  const parsed = splitSpecifier(spec);
  if (!isSafePackagePath(parsed.pkg, parsed.subpath ?? ""))
    throw new Error(`invalid package specifier "${spec}"`);
  return parsed;
}

/**
 * {@link parseSpecifier}'s split without the package-name check, for names that are not
 * resolved as packages: a host-provided name or a custom resolver's specifier (`@/lib`) is the
 * host's own. Only what would leave a folder is refused (a `.` or `..` segment, a backslash):
 * the result still becomes a proxy path.
 */
export function splitSpecifier(spec: string): { pkg: string; version?: string; subpath?: string } {
  const parsed = spec.startsWith("npm:") ? parseNpmSpecifier(spec) : parseBareSpecifier(spec);
  const segments = `${parsed.pkg}/${parsed.subpath ?? ""}`.split("/");
  if (spec.includes("\\") || segments.some((s) => s === "." || s === ".."))
    throw new Error(`invalid package specifier "${spec}"`);
  return parsed;
}

function parseBareSpecifier(spec: string): { pkg: string; subpath?: string } {
  const parts = spec.split("/");
  const n = spec.startsWith("@") ? 2 : 1;
  const pkg = parts.slice(0, n).join("/");
  const subpath = parts.slice(n).join("/");
  return subpath ? { pkg, subpath } : { pkg };
}

/** No empty name part nor one starting with `.`, no `.`, `..` or empty subpath segment (but a trailing
 *  `/`), no backslash. */
function isSafePackagePath(pkg: string, subpath: string): boolean {
  if (pkg.includes("\\") || subpath.includes("\\")) return false;
  const names = pkg.startsWith("@") ? pkg.slice(1).split("/") : [pkg];
  if (names.some((n) => n === "" || n.startsWith("."))) return false;
  const segments = subpath.split("/");
  if (segments.at(-1) === "") segments.pop();
  return segments.every((s) => s !== "" && s !== "." && s !== "..");
}

function parseNpmSpecifier(spec: string): { pkg: string; version?: string; subpath?: string } {
  const rest = spec.slice("npm:".length);
  const scoped = rest.startsWith("@");
  const slash = scoped ? rest.indexOf("/", rest.indexOf("/") + 1) : rest.indexOf("/");
  const head = slash < 0 ? rest : rest.slice(0, slash);
  const subpath = slash < 0 ? "" : rest.slice(slash + 1);
  const at = head.indexOf("@", scoped ? 1 : 0);
  const pkg = at < 0 ? head : head.slice(0, at);
  const version = at < 0 ? undefined : head.slice(at + 1);
  const valid = scoped ? /^@[^/@\s]+\/[^/@\s]+$/ : /^[^/@\s]+$/;
  if (!valid.test(pkg) || version === "") throw new Error(`malformed npm: specifier "${spec}"`);
  return { pkg, ...(version ? { version } : {}), ...(subpath ? { subpath } : {}) };
}

/**
 * Relative URL from one canonical module id to another (both are slash paths with
 * no leading slash, filename last). Keeps served imports mount-prefix-portable.
 */
export function relativeUrl(fromId: string, toId: string): string {
  const from = fromId.split("/").slice(0, -1); // importer directory parts
  const to = toId.split("/");
  let i = 0;
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  const ups = from.length - i;
  const rel = [...Array(ups).fill(".."), ...to.slice(i)].join("/");
  return rel.startsWith(".") ? rel : `./${rel}`;
}
