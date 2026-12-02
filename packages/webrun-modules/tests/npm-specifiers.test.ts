import { MemFilesApi } from "@statewalker/webrun-files-mem";
import semver from "semver";
import { describe, expect, it } from "vitest";
import { newHostRegistry } from "../src/deps/host-registry.js";
import { depsEntryPath } from "../src/deps/proxy.js";
import { parseSpecifier } from "../src/index.js";
import { newModuleServer } from "../src/server/new-module-server.js";
import type { Source } from "../src/types.js";

const enc = new TextEncoder();

/** An in-memory `Source` with several versions per package; a range picks the highest match. */
function versionedSource(packages: Record<string, Record<string, Record<string, string>>>) {
  const loads: string[] = [];
  const source: Source = {
    matches: (ref) => "pkg" in ref,
    async load(ref) {
      if (!("pkg" in ref)) throw new Error("not a package");
      loads.push(`${ref.pkg}@${ref.version ?? "latest"}`);
      const versions = packages[ref.pkg] ?? {};
      // One dist-tag, as a registry has them: `legacy` names the oldest version.
      const range =
        ref.version === "legacy" ? Object.keys(versions).sort(semver.compare)[0] : ref.version;
      const version = semver.maxSatisfying(Object.keys(versions), range ?? "*");
      const tree = version && versions[version];
      if (!version || !tree) throw new Error(`no package ${ref.pkg}@${ref.version}`);
      const manifest = { name: ref.pkg, version, ...JSON.parse(tree["/package.json"] ?? "{}") };
      const files = new MemFilesApi();
      for (const [path, text] of Object.entries({
        ...tree,
        "/package.json": JSON.stringify(manifest),
      }))
        await files.write(path, [enc.encode(text)]);
      return { name: ref.pkg, version, files, manifest };
    },
  };
  return { source, loads };
}

async function project(tree: Record<string, string>) {
  const p = new MemFilesApi();
  for (const [path, text] of Object.entries(tree)) await p.write(path, [enc.encode(text)]);
  return p;
}

describe("parseSpecifier", () => {
  it("reads npm:<name>[@<range>][/<subpath>], scoped or not", () => {
    expect(parseSpecifier("npm:@observablehq/plot")).toEqual({ pkg: "@observablehq/plot" });
    expect(parseSpecifier("npm:d3-dsv@3")).toEqual({ pkg: "d3-dsv", version: "3" });
    expect(parseSpecifier("npm:@a/b@^1.2.0/dist/x.js")).toEqual({
      pkg: "@a/b",
      version: "^1.2.0",
      subpath: "dist/x.js",
    });
    expect(parseSpecifier("npm:lodash/fp")).toEqual({ pkg: "lodash", subpath: "fp" });
    expect(parseSpecifier("npm:pkg@next")).toEqual({ pkg: "pkg", version: "next" });
  });

  it("leaves bare specifiers as they were: no version, ever", () => {
    expect(parseSpecifier("react")).toEqual({ pkg: "react" });
    expect(parseSpecifier("@a/b/c.js")).toEqual({ pkg: "@a/b", subpath: "c.js" });
    expect(parseSpecifier("pkg@1")).toEqual({ pkg: "pkg@1" });
  });

  it("throws for a malformed npm: specifier, naming it", () => {
    for (const spec of ["npm:", "npm:@scope", "npm:@scope/", "npm:pkg@", "npm:/x", "npm:@/x"])
      expect(() => parseSpecifier(spec), spec).toThrow(`malformed npm: specifier "${spec}"`);
  });

  it("refuses dot-segment names and subpaths, naming the specifier", () => {
    for (const spec of [
      ".",
      "..",
      ".hidden",
      "@../..",
      "@../../x",
      "@./x",
      "@scope/..",
      "@scope/.x",
      "@scope//x",
      "react/../../x",
      "react/./x",
      "react/x/..",
      "react/a//b",
      "@scope/pkg/../x",
      "pkg\\x",
      "react/a\\..\\b",
      "npm:..",
      "npm:.x",
      "npm:@../..",
      "npm:@scope/..",
      "npm:react/../../x",
      "npm:react@18/./x",
      "npm:@a/b@1/x/../../y",
    ])
      expect(() => parseSpecifier(spec), spec).toThrow(`invalid package specifier "${spec}"`);
  });

  it("keeps names and subpaths with dots inside", () => {
    expect(parseSpecifier("lodash.debounce")).toEqual({ pkg: "lodash.debounce" });
    expect(parseSpecifier("@scope/a.b")).toEqual({ pkg: "@scope/a.b" });
    expect(parseSpecifier("pkg/dist/x.min.js")).toEqual({ pkg: "pkg", subpath: "dist/x.min.js" });
    expect(parseSpecifier("pkg/.well-known/x")).toEqual({ pkg: "pkg", subpath: ".well-known/x" });
    expect(parseSpecifier("process/")).toEqual({ pkg: "process" });
    expect(parseSpecifier("npm:lodash.debounce@4/x.js")).toEqual({
      pkg: "lodash.debounce",
      version: "4",
      subpath: "x.js",
    });
  });
});

describe("depsEntryPath with npm: specifiers", () => {
  it("bare and unversioned npm: forms keep the bare path; a range gets its own folder", () => {
    expect(depsEntryPath("react")).toBe("react/index.js");
    expect(depsEntryPath("npm:react")).toBe("react/index.js");
    expect(depsEntryPath("npm:@observablehq/plot/dot.js")).toBe("@observablehq/plot/dot.js");
    expect(depsEntryPath("npm:d3-dsv@3")).toBe("d3-dsv@3/index.js");
    expect(depsEntryPath("npm:d3-dsv@2")).toBe("d3-dsv@2/index.js");
    expect(depsEntryPath("npm:@a/b@^1.2/x")).toBe("@a/b@_5e1.2/x.js");
  });

  it("characters a URL path would encode are escaped, without collisions", () => {
    const a = depsEntryPath("npm:p@>=1 <2");
    const b = depsEntryPath("npm:p@>=1_<2");
    expect(a).toMatch(/^p@[A-Za-z0-9._~*+-]+\/index\.js$/);
    expect(a).not.toBe(b);
    expect(encodeURI(a)).toBe(a);
  });
});

describe("module server with npm: specifiers", () => {
  const DEP = {
    "1.0.0": {
      "/package.json": JSON.stringify({
        type: "module",
        exports: { ".": "./index.js", "./x": "./x.js" },
      }),
      "/index.js": 'export const v = "dep1";\nexport default "dep1-default";\n',
      "/x.js": 'export const x = "x1";\n',
    },
    "2.0.0": {
      "/package.json": JSON.stringify({
        type: "module",
        exports: { ".": "./index.js", "./x": "./x.js" },
      }),
      "/index.js": 'export const v = "dep2";\nexport default "dep2-default";\n',
      "/x.js": 'export const x = "x2";\n',
    },
  };

  it("serves a module whose npm: imports name ranges: each range its own proxy and version", async () => {
    const p = await project({
      "/app.js": [
        'import d1, { v as v1 } from "npm:dep@1";',
        'import { v as v2 } from "npm:dep@2";',
        'import { x } from "npm:dep@1/x";',
        "export const out = [d1, v1, v2, x].join(' ');",
      ].join("\n"),
    });
    const { source } = versionedSource({ dep: DEP });
    const server = newModuleServer({ cache: new MemFilesApi(), project: p, sources: [source] });
    const code = await (await server.fetch(new Request("http://h/~/app.js"))).text();
    expect(code).toContain("./~deps/dep@1/index.js");
    expect(code).toContain("./~deps/dep@2/index.js");
    expect(code).toContain("./~deps/dep@1/x.js");
    const p1 = await (await server.fetch(new Request("http://h/~/~deps/dep@1/index.js"))).text();
    const p2 = await (await server.fetch(new Request("http://h/~/~deps/dep@2/index.js"))).text();
    const px = await (await server.fetch(new Request("http://h/~/~deps/dep@1/x.js"))).text();
    expect(p1).toContain("dep@1.0.0/index.js");
    expect(p2).toContain("dep@2.0.0/index.js");
    expect(px).toContain("dep@1.0.0/x.js");
  });

  it("a module importing a dot-segment specifier fails, naming it", async () => {
    for (const spec of ["react/../../x", "@../../x", "npm:.."]) {
      const p = await project({ "/app.js": `import ${JSON.stringify(spec)};\n` });
      const { source, loads } = versionedSource({ react: DEP });
      const server = newModuleServer({ cache: new MemFilesApi(), project: p, sources: [source] });
      const res = await server.fetch(new Request("http://h/~/app.js"));
      expect(res.status, spec).toBe(500);
      expect(await res.text(), spec).toContain(`invalid package specifier "${spec}"`);
      expect(loads, spec).toEqual([]);
    }
  });

  it("an explicit range wins over the importing package's manifest", async () => {
    const p = await project({ "/app.js": 'export { out } from "user";\n' });
    const { source, loads } = versionedSource({
      dep: DEP,
      user: {
        "1.0.0": {
          "/package.json": JSON.stringify({
            type: "module",
            main: "index.js",
            dependencies: { dep: "^2.0.0" },
          }),
          "/index.js":
            'import { v as a } from "npm:dep@1";\nimport { v as b } from "dep";\nexport const out = a + "/" + b;\n',
        },
      },
    });
    const server = newModuleServer({ cache: new MemFilesApi(), project: p, sources: [source] });
    await (await server.fetch(new Request("http://h/~/app.js"))).text();
    const user = await (await server.fetch(new Request("http://h/user@1.0.0/index.js"))).text();
    expect(user).toContain("./~deps/dep@1/index.js");
    expect(user).toContain("./~deps/dep/index.js");
    const pin = await (
      await server.fetch(new Request("http://h/user@1.0.0/~deps/dep@1/index.js"))
    ).text();
    const bare = await (
      await server.fetch(new Request("http://h/user@1.0.0/~deps/dep/index.js"))
    ).text();
    expect(pin).toContain("dep@1.0.0/index.js");
    expect(bare).toContain("dep@2.0.0/index.js");
    expect(loads).toEqual(expect.arrayContaining(["dep@1", "dep@^2.0.0"]));
  });

  it("an explicit dist-tag is loaded, not taken from a version already pinned", async () => {
    const p = await project({
      "/a.js": 'export { v } from "dep";\n',
      "/b.js": 'export { v } from "npm:dep@legacy";\n',
    });
    const { source, loads } = versionedSource({ dep: DEP });
    const server = newModuleServer({ cache: new MemFilesApi(), project: p, sources: [source] });
    // The bare import pins dep to its latest, 2.0.0.
    await (await server.fetch(new Request("http://h/~/a.js"))).text();
    const bare = await (await server.fetch(new Request("http://h/~/~deps/dep/index.js"))).text();
    expect(bare).toContain("dep@2.0.0/index.js");
    await (await server.fetch(new Request("http://h/~/b.js"))).text();
    const tagged = await (
      await server.fetch(new Request("http://h/~/~deps/dep@legacy/index.js"))
    ).text();
    expect(tagged).toContain("dep@1.0.0/index.js");
    expect(loads).toContain("dep@legacy");
  });

  it("CSS @import of an npm: specifier honours its range", async () => {
    const p = await project({ "/app.css": '@import "npm:theme@1/base.css";\n' });
    const { source } = versionedSource({
      theme: {
        "1.0.0": { "/package.json": "{}", "/base.css": "a { color: red }\n" },
        "2.0.0": { "/package.json": "{}", "/base.css": "a { color: blue }\n" },
      },
    });
    const server = newModuleServer({ cache: new MemFilesApi(), project: p, sources: [source] });
    const css = await (await server.fetch(new Request("http://h/~/app.css"))).text();
    expect(css).toContain("theme@1.0.0/base.css");
  });

  it("a host-provided name covers its npm: spelling", async () => {
    const p = await project({
      "/app.js": 'import { marker } from "npm:react";\nexport const m = marker;\n',
    });
    const server = newModuleServer({
      cache: new MemFilesApi(),
      project: p,
      provided: newHostRegistry({ react: { marker: "ME" } }),
    });
    const code = await (await server.fetch(new Request("http://h/~/app.js"))).text();
    expect(code).toContain("./~deps/react/index.js");
    const proxy = await (await server.fetch(new Request("http://h/~/~deps/react/index.js"))).text();
    expect(proxy).toContain('globalThis.__webrunHostRegistry.get("react")');
  });
});

// #112 gate: the package-name check applies to package resolution only. A host-provided name
// and a custom resolver's specifier are the host's own names, matched before any parsing.
describe("names that are not package names, before package resolution", () => {
  it("a host-provided alias-style name (@/lib) still binds to the host", async () => {
    const registry = newHostRegistry({ "@/lib": { hello: "host" } });
    const p = new MemFilesApi();
    await p.write("/app.ts", [
      enc.encode('import { hello } from "@/lib";\nexport const h = hello;\n'),
    ]);
    const server = newModuleServer({ cache: new MemFilesApi(), project: p, provided: registry });
    const res = await server.fetch(new Request("http://h/~/app.ts"));
    expect(res.status).toBe(200);
    const code = await res.text();
    expect(code).toContain("./~deps/@/lib/index.js");
    const proxy = await (await server.fetch(new Request("http://h/~/~deps/@/lib/index.js"))).text();
    expect(proxy).toContain('globalThis.__webrunHostRegistry.get("@/lib")');
  });

  it("a custom resolver still gets an alias-style specifier", async () => {
    const p = new MemFilesApi();
    await p.write("/app.ts", [enc.encode('import { x } from "@/x";\nexport const y = x;\n')]);
    const server = newModuleServer({
      cache: new MemFilesApi(),
      project: p,
      resolveEndpoint: {
        resolve: async (spec: string) => ({
          kind: "cdn" as const,
          url: `https://cdn.example/${spec}`,
        }),
      },
    });
    expect((await server.fetch(new Request("http://h/~/app.ts"))).status).toBe(200);
    const proxy = await (await server.fetch(new Request("http://h/~/~deps/@/x/index.js"))).text();
    expect(proxy).toContain("https://cdn.example/@/x");
  });

  it("a proxy path still refuses what would leave its folder", () => {
    for (const spec of ["react/../x", "react/./x", "a\\b", ".."])
      expect(() => depsEntryPath(spec)).toThrow(/invalid package specifier/);
  });
});
