---
'gt': patch
---

`gt` formats the files it writes with the project's own Prettier or ESLint. It used to import them by name, which finds only a copy that the CLI's own install location can see, so a project with `hoist=false`, or a CLI installed globally, got "No supported formatter detected" or the next formatter in line. A project on Prettier 2 is formatted too; that failed with `prettier.resolveConfig is not a function`.
