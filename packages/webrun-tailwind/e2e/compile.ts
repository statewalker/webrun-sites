// The compile both runtimes run: Tailwind's stylesheets from a MemFilesApi (the package's tree)
// and a project @import, in used-classes mode. Bundled once by e2e/browser.mjs and run in Node
// and in Chromium.
import { writeText } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { compileTailwind, tailwindStylesheetsFromFiles } from "../src/index.js";

export async function run(tailwind: Record<string, string>) {
  const files = new MemFilesApi();
  for (const [name, text] of Object.entries(tailwind))
    await writeText(files, `/node_modules/tailwindcss/${name}`, text);
  await writeText(files, "/site/tokens.css", "@theme { --color-brand: #0a7f3c; }");
  const css = await compileTailwind({
    css: '@import "tailwindcss";\n@import "./tokens.css";',
    base: "/site",
    files,
    stylesheets: tailwindStylesheetsFromFiles(files, "/node_modules/tailwindcss"),
    sources: ['<main class="flex bg-brand md:p-6"><p class="underline">x</p></main>'],
  });
  return {
    css,
    used: /\.bg-brand\s*\{/.test(css) && /\.md\\:p-6\s*\{/.test(css),
    absent: !/\.p-7\s*\{/.test(css),
  };
}
