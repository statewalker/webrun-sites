---
"@statewalker/webrun-modules": patch
---

`parseSpecifier` refuses a package specifier whose name or scope is empty or starts with `.` (`..`, `@../x`, `npm:..`), whose subpath has a `.`, `..` or empty segment (`react/../../x`), or that holds a backslash, with `invalid package specifier "<spec>"`; the server answers the importing module 500 with that reason instead of building a `~deps` path out of it.
