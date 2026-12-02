/**
 * Split a package specifier into package name, version range and subpath (scope-aware).
 *
 * Two forms: bare (`react`, `@a/b/c.js`), which never carries a version (`pkg@1` is a
 * package named `pkg@1`, as Node reads it), and `npm:<name>[@<range>][/<subpath>]`, the
 * notation of Observable notebooks (`npm:d3-dsv@3`, `npm:@observablehq/plot`), whose range
 * is whatever comes between the name's `@` and the next `/` (a semver range, a version or
 * a dist-tag). A malformed `npm:` specifier throws.
 */
export function parseSpecifier(spec: string): { pkg: string; version?: string; subpath?: string } {
  if (spec.startsWith("npm:")) return parseNpmSpecifier(spec);
  const parts = spec.split("/");
  if (spec.startsWith("@")) {
    const pkg = parts.slice(0, 2).join("/");
    const subpath = parts.slice(2).join("/");
    return subpath ? { pkg, subpath } : { pkg };
  }
  const [pkg, ...rest] = parts;
  const subpath = rest.join("/");
  return subpath ? { pkg, subpath } : { pkg };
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
