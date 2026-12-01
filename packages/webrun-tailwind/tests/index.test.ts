/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readText, writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import type { PreprocessContext } from "@statewalker/webrun-modules";
import { describe, expect, it } from "vitest";
import {
  bundledTailwindStylesheets,
  compileTailwind,
  generateTailwindCss,
  TAILWIND_VERSION,
  tailwindCacheKey,
  tailwindStylesheetsFromFiles,
  tailwindStylesheetsFromUrl,
} from "../src/index.js";

// A source with no project `@import` never touches ctx.files, so a bare ctx suffices.
const noCtx = {} as PreprocessContext;

describe("generateTailwindCss", () => {
  it("emits the all-classes stylesheet (legacy @tailwind source → import prepended)", async () => {
    const css = await generateTailwindCss(
      "@tailwind base;\n@tailwind utilities;",
      noCtx,
      "~/s.css",
    );
    expect(css).toMatch(/\.flex\b/);
    expect(css).toMatch(/\.p-4\b/); // full set, not the partial one a bare @tailwind entry yields
  });

  it("honors the entry's own @theme customizations (custom tokens → real utilities)", async () => {
    const css = await generateTailwindCss(
      '@import "tailwindcss";\n@theme { --color-brand: #123456; }',
      noCtx,
      "~/s.css",
    );
    expect(css).toMatch(/\.bg-brand\b/); // a utility derived from the custom token exists
    expect(css).toContain("#123456"); // and carries the project's value, not a default
  });
});

describe("tailwindCacheKey", () => {
  it("returns the pinned version, independent of the source bytes", () => {
    expect(tailwindCacheKey("a")).toBe(TAILWIND_VERSION);
    expect(tailwindCacheKey("b")).toBe(TAILWIND_VERSION);
  });
});

// ---- Isomorphic compile: Tailwind's stylesheets through a FilesApi or fetch ----

const TAILWIND_FILES = ["index.css", "preflight.css", "theme.css", "utilities.css"];

/** The installed tailwindcss package's stylesheets, as a FilesApi (the package's tree). */
async function tailwindPackageFiles(): Promise<MemFilesApi> {
  const dir = dirname(createRequire(import.meta.url).resolve("tailwindcss/index.css"));
  const files = new MemFilesApi();
  for (const name of TAILWIND_FILES)
    await writeText(
      files,
      `/node_modules/tailwindcss/${name}`,
      readFileSync(join(dir, name), "utf8"),
    );
  return files;
}

const SITE_CSS = '@import "tailwindcss";\n@theme { --color-brand: #0a7f3c; }';

describe("compileTailwind", () => {
  it("used-classes mode: classes found in the sources are generated, others are not", async () => {
    const stylesheets = tailwindStylesheetsFromFiles(
      await tailwindPackageFiles(),
      "/node_modules/tailwindcss",
    );
    const css = await compileTailwind({
      css: SITE_CSS,
      stylesheets,
      sources: [
        '<main class="flex bg-brand md:p-6">',
        'export const Card = () => <div className={cx("underline", x)} />;',
      ],
    });
    expect(css).toMatch(/\.flex\s*\{/);
    expect(css).toMatch(/\.bg-brand\s*\{/);
    expect(css).toContain("#0a7f3c");
    expect(css).toMatch(/\.underline\s*\{/);
    expect(css).toMatch(/\.md\\:p-6\s*\{/);
    expect(css).not.toMatch(/\.p-7\s*\{/);
    expect(css).not.toMatch(/\.grid\s*\{/);
    expect(css).not.toMatch(/\.text-brand\s*\{/);
  });

  it("all-classes mode (no sources) generates the whole utility set", async () => {
    const css = await compileTailwind({
      css: SITE_CSS,
      stylesheets: tailwindStylesheetsFromFiles(
        await tailwindPackageFiles(),
        "/node_modules/tailwindcss",
      ),
    });
    expect(css).toMatch(/\.p-7\s*\{/);
    expect(css).toMatch(/\.text-brand\s*\{/);
  });

  it("reads the stylesheets through fetch as through a FilesApi: the same CSS", async () => {
    const files = await tailwindPackageFiles();
    const fetchFromFiles = (async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      return (await files.exists(path))
        ? new Response(await readText(files, path))
        : new Response("", { status: 404 });
    }) as typeof fetch;
    const sources = ['<p class="text-brand italic">'];
    const viaFiles = await compileTailwind({
      css: SITE_CSS,
      sources,
      stylesheets: tailwindStylesheetsFromFiles(files, "/node_modules/tailwindcss"),
    });
    const viaFetch = await compileTailwind({
      css: SITE_CSS,
      sources,
      stylesheets: tailwindStylesheetsFromUrl(
        "https://cdn.example/node_modules/tailwindcss/",
        fetchFromFiles,
      ),
    });
    expect(viaFetch).toBe(viaFiles);
    expect(viaFiles).toMatch(/\.italic\s*\{/);
  });

  it("project @imports are read from the project's FilesApi", async () => {
    const project = new MemFilesApi();
    await writeText(project, "/styles/tokens.css", "@theme { --color-ink: #101820; }");
    const css = await compileTailwind({
      css: '@import "tailwindcss";\n@import "./tokens.css";',
      base: "/styles",
      files: project,
      sources: ["text-ink"],
      stylesheets: tailwindStylesheetsFromFiles(
        await tailwindPackageFiles(),
        "/node_modules/tailwindcss",
      ),
    });
    expect(css).toMatch(/\.text-ink\s*\{/);
    expect(css).toContain("#101820");
  });

  it("the stylesheets shipped with the package are those of the installed Tailwind", async () => {
    const installed = await tailwindPackageFiles();
    for (const name of TAILWIND_FILES)
      expect(await bundledTailwindStylesheets(name), name).toBe(
        await readText(installed, `/node_modules/tailwindcss/${name}`),
      );
    const pkg = JSON.parse(
      readFileSync(
        join(
          dirname(createRequire(import.meta.url).resolve("tailwindcss/index.css")),
          "package.json",
        ),
        "utf8",
      ),
    );
    expect(TAILWIND_VERSION).toBe(pkg.version);
  });
});

describe("the package's source", () => {
  it("imports no node:* module", () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), "../src");
    for (const name of readdirSync(src)) {
      const text = readFileSync(join(src, name), "utf8");
      expect(text, name).not.toMatch(/from\s+["']node:|import\(\s*["']node:|types="node"/);
    }
  });
});
