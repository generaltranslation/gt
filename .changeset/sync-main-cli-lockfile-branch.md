---
'gt': patch
---

From `main` (gt 2.28.5): resolve the current branch before reading `gt-lock.json` in `gt save-local`, so the `files.gt` template is looked up and published under the branch the files belong to. Also warn, and avoid reporting a clean success, when a locale whose recorded hash already differs cannot be compared because the server has no copy of the version in the lockfile. `gt save-local` now ends with "Local edits saved successfully" or "No local edits were saved", with the number of skipped locales. It resolves no branch, which can create one on the remote, when no file is configured and `gt-lock.json` holds no template (#2987).
