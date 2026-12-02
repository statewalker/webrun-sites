---
"@statewalker/webrun-bundler": minor
---

`npm:<name>[@<range>][/<subpath>]` specifiers (Observable's notation) bundle like bare ones. `PackageStore.get(name, importer, range?)` receives the explicit range: `npmPackages` loads it over the importer's manifest, `nodeModulesPackages` passes over an installed copy that does not satisfy it (so `chainPackages` falls through to the registry), and `chainPackages` passes it on. A malformed `npm:` specifier is a resolve error naming it.
