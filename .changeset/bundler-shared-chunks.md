---
"@statewalker/webrun-bundler": minor
---

`bundle({ entries })` bundles several entries in one run; with `splitting` (the default) their shared modules go to `chunk-<hash>.js` files the entries import relatively, and every output (entries, then chunks, each with its map) is in the result's new `files`.
