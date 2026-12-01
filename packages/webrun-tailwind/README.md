# @statewalker/webrun-tailwind

## What it is

Tailwind CSS v4 in any runtime. `compileTailwind` compiles a stylesheet that uses Tailwind
in Node, in a browser tab or in a worker: Tailwind's own stylesheets come from a
[`FilesApi`](https://www.npmjs.com/package/@statewalker/webrun-files), from `fetch` or from
the copies shipped with this package, never from a disk. It generates every utility, or, in
used-classes mode, only the classes found in the sources you give it.

The package also holds a build-only transform for the `@statewalker/webrun-modules` transform
registry, which turns a project stylesheet into a `.css` artifact with every utility class,
styled with the project's own theme.

## Why it exists

A static site generator that runs in a browser tab as well as in Node needs Tailwind without
`node:fs`, and a site's CSS should hold only what its theme, components and pages use. The
modules pipeline, on the other hand, has no markup to scan (pages are built from TS/TSX at run
time and class names can be computed), so its transform emits the whole utility set once.
That generation is slow and the output large (about 23,000 classes with Tailwind 4.3.3), so it
runs only in the batch build (`@statewalker/webrun-modules-build`), where the result is cached.

## How to use

### Install

```sh
pnpm add @statewalker/webrun-tailwind
```

Runtime dependencies: `@statewalker/webrun-files`, `@statewalker/webrun-modules` and
`tailwindcss` (v4). It imports no `node:*` module.

### One entry point

| Export | What it is |
| --- | --- |
| `compileTailwind({ css, stylesheets?, files?, base?, sources?, candidates? })` | Compiles `css`; with `sources`/`candidates`, only the classes they use. |
| `tailwindStylesheetsFromFiles(files, root?)` | Tailwind's stylesheets from a tailwindcss package tree in a FilesApi. |
| `tailwindStylesheetsFromUrl(base, fetch?)` | The same, fetched from where the package is served. |
| `bundledTailwindStylesheets` | The copies shipped with this package (the default). |
| `findCandidates(sources)` | The tokens of `sources` that could be classes. |
| `newTailwindTransform({ stylesheets? })` | A `RegisteredTransform` with `inType: "tailwind-css"`, `outType: "css"`. |
| `generateTailwindCss(source, ctx, entryId, { stylesheets? })` | The full stylesheet for an entry; the transform calls it. |
| `tailwindCacheKey(source)` | The version string folded into the build's cache key. |
| `TAILWIND_VERSION` | The tailwindcss version of the shipped stylesheets (`"4.3.3"`). |

### Compile only the classes a site uses

```ts
import { compileTailwind, tailwindStylesheetsFromFiles } from "@statewalker/webrun-tailwind";

const css = await compileTailwind({
  css: `@import "tailwindcss";\n${themeCss}`,
  // tailwindcss as the package store holds it (a FilesApi), at the package's directory
  stylesheets: tailwindStylesheetsFromFiles(tailwindPackage.files, "/"),
  files: themeFiles, // for the stylesheet's own `@import "./x.css"`, from `base`
  base: "/",
  sources: [...pagesHtml, ...componentSources],
});
```

A class in `sources` is generated; one that appears nowhere is not. Classes are found by
splitting the texts on whitespace, quotes, backticks, brackets, `=`, `;` and `,`, so a class
built at run time (`"p-" + n`) is not seen: list such classes in `candidates`. Without
`sources` and `candidates`, every utility of the design system is generated.

### Register it on a transform registry

`@statewalker/webrun-modules-build` does this for you. A custom driver that builds
its own `PreprocessContext` registers it like this:

```ts
import { newDefaultTransformRegistry } from "@statewalker/webrun-modules";
import { newTailwindTransform } from "@statewalker/webrun-tailwind";

const transforms = newDefaultTransformRegistry();
transforms.register(newTailwindTransform());
// ctx.transforms = transforms
```

`preprocessModule` requires `ctx.transforms` to be set; without the Tailwind
entry, a Tailwind stylesheet is handled by the plain CSS transform.

## Examples

### `newTailwindTransform`: a project entry with a custom theme

Project file `/styles.css`:

```css
@import "tailwindcss";

@theme {
  --color-brand: #0a7;
}
```

When the build reaches `/styles.css`, `detectInputType` classifies it as
`tailwind-css` and the transform writes the generated stylesheet, including
utilities such as `bg-brand` and `text-brand`, to the cache at the entry's
emitted path, plus `<path>.exports.json`.

### `tailwindCacheKey`: version-keyed caching

```ts
import { tailwindCacheKey } from "@statewalker/webrun-tailwind";

tailwindCacheKey(source); // → "4.3.3" (or $TW_CACHE_VER when the runtime has a `process` and it is set)
```

The build hashes `tailwindCacheKey(source) + "\n" + source`, so an unchanged entry
reuses the cached multi-megabyte artifact.

## Internals

### Generation honors the entry's customizations

1. The entry source drives `__unstable__loadDesignSystem(…)`, so its `@theme`
   tokens, `@utility`/`@layer` rules and sibling `@import`s take effect.
   Tailwind's own CSS comes from the transform's `stylesheets` (by default the copies
   shipped with the package); project `@import`s are read through `ctx.files`. `@import "tailwindcss"` is prepended when the source uses only
   `@tailwind` directives, because those alone load a partial utility set.
2. `getClassList()` enumerates every utility class name, including ones derived
   from custom tokens.
3. `compile(entry).build(classNames)` emits the stylesheet.
4. The result goes through the shared CSS transform (Lightning CSS), so it is
   processed the same way as any other stylesheet.

### Why the request-time server never runs it

The server's default registry has no `tailwind-css` entry. A Tailwind stylesheet
served at request time falls back (via `coarseBucket`) to the plain `css`
transform, so the server's output does not depend on whether this package is
installed.

### How a `.css` file is detected as Tailwind

`detectInputType` in `@statewalker/webrun-modules` classifies a `.css` as
`tailwind-css` when its content matches `/^\s*@tailwind\b/m` or
`/^\s*@import\s+["']tailwindcss["']/m`.

### What will surprise you

- **Subpath imports are not detected.** An entry with only
  `@import "tailwindcss/utilities"` is treated as plain CSS. Keep
  `@import "tailwindcss"` as a top-level rule.
- **Comments can trigger detection.** A line starting with `@tailwind` or
  `@import "tailwindcss"` inside a block comment still matches.
- **A sibling import is emitted twice.** `@import "./tokens.css"` in the entry is
  inlined into the generated stylesheet, and the build also emits `/~/tokens.css`
  on its own (unreferenced, harmless).
- **The shipped stylesheets follow the installed Tailwind by hand.**
  `src/tailwind-stylesheets.ts` (and `TAILWIND_VERSION`) is generated from the installed
  tailwindcss by `pnpm embed` (`scripts/embed-stylesheets.mjs`). After a Tailwind upgrade the
  package's test fails until it is regenerated, so the cache key and the stylesheets always
  name the version they come from.
- **Missing `ctx.files` fails project imports** with
  `webrun-tailwind: ctx.files required to resolve project @import`.

### Tests

`pnpm test` runs the Node suite (used-classes and all-classes modes, FilesApi and `fetch`
sources, the shipped stylesheets against the installed package, no `node:*` in `src/`).
`pnpm test:browser` runs `e2e/browser.mjs`: one bundle of `compileTailwind` reading from a
`MemFilesApi` runs in Node and in Chromium, and both give the same CSS.

### Dependencies

`tailwindcss` (generation), `@statewalker/webrun-modules` (the
`RegisteredTransform` and `PreprocessContext` contract), `@statewalker/webrun-files`
(`readText`/`writeText` for project imports and output).

## License

MIT
