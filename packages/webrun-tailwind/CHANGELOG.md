# @statewalker/webrun-tailwind

## 0.5.2

### Patch Changes

- 2aebc65: Ships tailwindcss 4.3.5's stylesheets (`TAILWIND_VERSION` is `"4.3.5"`; the stylesheets themselves are unchanged from 4.3.3).
- Updated dependencies
  - @statewalker/webrun-modules@0.5.2

## 0.5.1

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules ^0.5.0 -> ^0.5.1

## 0.5.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules crosses a breaking line

### Patch Changes

- Updated dependencies [81367b9]
  - @statewalker/webrun-modules@0.5.0

## 0.4.0

### Minor Changes

- b4d6a0a: Isomorphic: no `node:*` import. `compileTailwind` reads Tailwind's stylesheets through a FilesApi (`tailwindStylesheetsFromFiles`), `fetch` (`tailwindStylesheetsFromUrl`) or the copies now shipped with the package (`bundledTailwindStylesheets`, the default), and with `sources` compiles only the classes found in them. `newTailwindTransform` and `generateTailwindCss` take an optional `stylesheets`.

## 0.3.0

### Minor Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules crosses a breaking line

### Patch Changes

- Updated dependencies [e45095a]
- Updated dependencies [8c72b59]
- Updated dependencies [908c8a4]
  - @statewalker/webrun-modules@0.4.0

## 0.2.4

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: src/index.test.ts

## 0.2.3

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules ^0.3.5 -> ^0.3.6

## 0.2.2

### Patch Changes

- Release of the changes since the last published version:
  
  - @statewalker/webrun-modules ^0.3.3 -> ^0.3.4
- Updated dependencies [197f670]
  - @statewalker/webrun-modules@0.3.5

## 0.2.1

### Patch Changes

- Release of the changes since the last published version:
  
  - files changed: README.md
- Updated dependencies
  - @statewalker/webrun-modules@0.3.3

## 0.1.2

### Patch Changes

- Republish both with `pnpm publish`, which resolves `catalog:` and `workspace:` specifiers
  into real version ranges. `webrun-tailwind@0.1.1` was published with plain `npm publish`,
  which ships them verbatim, so its manifest reached the registry carrying
  `"@statewalker/webrun-files": "catalog:"` — unresolvable for any consumer outside this
  workspace. `webrun-modules-build` pinned that exact version, so it broke too.

## 0.1.1

### Patch Changes

- Updated dependencies
  - @statewalker/webrun-modules@0.2.1
