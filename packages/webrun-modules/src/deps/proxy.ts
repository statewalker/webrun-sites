import { splitSpecifier } from "../server/specifiers.js";
import type { EndpointBinding, ModuleImport } from "../types.js";

const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** Words that are legal export NAMES but not binding identifiers, so a name among
 *  them cannot be `export const`-ed and takes the alias form instead. */
const RESERVED = new Set(
  (
    "await break case catch class const continue debugger default delete do else enum " +
    "export extends false finally for function if implements import in instanceof " +
    "interface let new null package private protected public return static super " +
    "switch this throw true try typeof var void while with yield"
  ).split(" "),
);

/** The module root that owns a `~deps/`: the project root (`~`) for authored
 *  sources, the package root (`{name}@{version}`) for npm files. Every id reaching
 *  here is one of those two forms, the only ones `loadRaw` accepts; any other id
 *  throws. A rootless proxy id (`~deps/react/index.js`) would lack the `/~deps/`
 *  segment both routing guards test for, so it would be walked as a real module
 *  and served as a 500 instead of failing here, at its cause. */
export function depsRoot(importerId: string): string {
  if (importerId.startsWith("~/")) return "~";
  const root = importerId.match(/^((?:@[^/]+\/)?[^/]+@[^/]+)\//)?.[1];
  if (root === undefined) {
    throw new Error(
      `depsRoot: ${JSON.stringify(importerId)} is neither a project id (~/…) nor a package id ({name}@{version}/…)`,
    );
  }
  return root;
}

/**
 * Path of one specifier's proxy inside its module's deps folder.
 *
 * Derived from the SPECIFIER ALONE, never from the resolved package: a `host`
 * binding short-circuits before any package is loaded, so there is no manifest to
 * read — and a specifier-derived path is what keeps a URL stable when a dependency
 * is swapped between host-provided and bundled, which is the whole point of the
 * folder. Extensions normalize to `.js` HERE rather than in the URL policy, so the
 * keep-ext server and the ext-map build produce one identical URL.
 */
export function depsEntryPath(specifier: string): string {
  if (specifier === "") return "~globals.js"; // the reserved free-globals pseudo-module
  // Split, not parsed as a package: a host-provided or custom-resolved name (`@/lib`) is the
  // host's own; only what would leave the deps folder is refused.
  const { pkg, version, subpath } = splitSpecifier(specifier);
  // `npm:<name>@<range>` gets a folder of its own per range, so two ranges of one
  // package never share a proxy; without a range it is the bare specifier's folder.
  const dir = version === undefined ? pkg : `${pkg}@${escapeRange(version)}`;
  if (!subpath) return `${dir}/index.js`;
  return `${dir}/${subpath.replace(/\.(?:m|c)?[jt]sx?$/i, "")}.js`;
}

/** A range as a path segment no URL layer re-encodes: every character outside
 *  `[A-Za-z0-9.~*+-]` (`_` included, so two ranges never meet) becomes `_<hex>`. */
function escapeRange(range: string): string {
  return range.replace(
    /[^A-Za-z0-9.~*+-]/g,
    (c) => `_${(c.codePointAt(0) as number).toString(16).padStart(2, "0")}`,
  );
}

/** Proxy id for one external specifier, in its importer's module-root deps folder.
 *  Every file of a module shares one proxy per specifier. */
export function proxyId(importerId: string, specifier: string, depsFolder = "~deps"): string {
  return `${depsRoot(importerId)}/${depsFolder}/${depsEntryPath(specifier)}`;
}

/**
 * The proxy module's ESM source. `local`/`cdn` re-export from a real ESM endpoint
 * (`binding.url` is the ready endpoint URL for BOTH — the caller shapes the local
 * one through the URL policy, so `proxyBody` never relativizes and the build's
 * ext-map policy is honored); `host` reads the shared runtime registry so every
 * proxy of a name yields the SAME instance; `inline` is the bundled body verbatim.
 */
export function proxyBody(args: {
  binding: EndpointBinding;
  imp: ModuleImport;
  registryKey: string;
  /** Whether the ENDPOINT itself exports a `default`, for `local`/`cdn` bindings.
   *  Supplied by the caller because only it can read the endpoint. When given it
   *  decides the `export { default }` line; when omitted (a `cdn` URL nothing can
   *  introspect) the line falls back to this importer's shape. */
  endpointHasDefault?: boolean;
  /** The host instance's own keys, for a `host` binding imported as a namespace.
   *  Supplied by the caller because only it can read the registry. */
  hostNames?: string[];
}): string {
  const { binding, imp } = args;
  const named = imp.names.filter((n) => IDENT_RE.test(n) && n !== "default");

  if (binding.kind === "inline") return binding.code;

  if (binding.kind === "host") {
    const lines = [
      `const __m = globalThis.${args.registryKey}.get(${JSON.stringify(binding.name)});`,
    ];
    if (imp.hasDefault || imp.hasNamespace || !named.length) lines.push("export default __m;");
    const unique = [...new Set(named)];
    unique.forEach((n, i) => {
      // A reserved word (`delete`) is a legal export name but not a `const`.
      if (RESERVED.has(n))
        lines.push(`const __n${i} = __m[${JSON.stringify(n)}];`, `export { __n${i} as ${n} };`);
      else lines.push(`export const ${n} = __m.${n};`);
    });
    // ESM cannot `export *` from a runtime object, so a namespace (`* as X`) gets the
    // keys the instance has NOW, at emit time. Alias form: a key may be a reserved
    // word (`delete`), legal as an export name but not as a `const`.
    if (imp.hasNamespace) {
      const extra = (args.hostNames ?? []).filter(
        (n) => IDENT_RE.test(n) && n !== "default" && !unique.includes(n),
      );
      extra.forEach((n, i) => {
        lines.push(`const __h${i} = __m[${JSON.stringify(n)}];`, `export { __h${i} as ${n} };`);
      });
    }
    return lines.join("\n");
  }

  // local | cdn — a real ESM endpoint we can re-export from; `binding.url` is the
  // ready endpoint URL (relative for `local`, absolute for `cdn`).
  const q = JSON.stringify(binding.url);
  // Re-export the endpoint WHOLESALE rather than the bindings this importer asked
  // for. One proxy is shared by every file of a module root, but on the lazy server
  // path those files are transformed one at a time — and a client links the proxy
  // URL as soon as the FIRST of them is linked, then never refetches it. A surface
  // narrowed to the importers seen so far is therefore a surface that breaks every
  // later importer needing anything more. `export *` is a superset of any named
  // list, so the body no longer depends on transform order.
  const lines: string[] = [`export * from ${q};`];
  // `export *` deliberately does not carry `default`, so the default needs its own
  // line — and it cannot be keyed to the importers seen so far either, for the same
  // reason the named list could not be. It is keyed to the ENDPOINT instead: emit it
  // exactly when the endpoint has a default to give, which no importer can change.
  // Re-exporting a `default` the endpoint lacks is a link error that would break
  // every importer of the proxy, not only the one that asked for a default.
  // `endpointHasDefault` undefined means the caller could not read the endpoint (an
  // opaque `cdn` URL); fall back to this importer's shape, as before.
  if (args.endpointHasDefault ?? imp.hasDefault) lines.push(`export { default } from ${q};`);
  return lines.join("\n");
}
