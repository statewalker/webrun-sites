---
"@statewalker/webrun-modules": minor
---

`npm:<name>[@<range>][/<subpath>]` specifiers (Observable's notation): `parseSpecifier` reads them and returns their range (`{ pkg, version?, subpath? }`; bare specifiers never get a version). The module server resolves them in served modules' imports, CSS `@import`/`url()` and `~deps` proxies, an explicit range winning over the importer's manifest; a ranged specifier's proxy has a folder per range (`~deps/d3-dsv@3/index.js`), and a host-provided name covers its `npm:` spelling.
