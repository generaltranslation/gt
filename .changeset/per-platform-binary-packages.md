---
'gt': patch
'gtx-cli': patch
---

`gt@bin` and `gtx-cli@bin` now download only the binary for your platform. Each binary is published as its own package, `@generaltranslation/gt-<os>-<cpu>` or `@generaltranslation/gtx-cli-<os>-<cpu>`, which the `bin` release lists as an optional dependency, so an install fetches one binary of about 50 MB instead of all five. When no binary of this release can run, for example on musl-based Linux, when optional dependencies are omitted or when the system refuses to start it, the CLI prints a warning and runs the JavaScript CLI instead of exiting with an error.
