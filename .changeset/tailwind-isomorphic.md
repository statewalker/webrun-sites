---
"@statewalker/webrun-tailwind": minor
---

Isomorphic: no `node:*` import. `compileTailwind` reads Tailwind's stylesheets through a FilesApi (`tailwindStylesheetsFromFiles`), `fetch` (`tailwindStylesheetsFromUrl`) or the copies now shipped with the package (`bundledTailwindStylesheets`, the default), and with `sources` compiles only the classes found in them. `newTailwindTransform` and `generateTailwindCss` take an optional `stylesheets`.
