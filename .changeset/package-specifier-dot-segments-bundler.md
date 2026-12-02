---
"@statewalker/webrun-bundler": patch
---

Package specifiers (bare and `npm:`) whose name or scope is empty or starts with `.` (`..`, `@../x`, `npm:..`), whose subpath has a `.`, `..` or empty segment (`react/../../x`), or that hold a backslash are a resolve error, `invalid package specifier "<spec>"`, instead of a walk outside `node_modules`.
