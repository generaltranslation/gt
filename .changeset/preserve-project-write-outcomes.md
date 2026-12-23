---
'@generaltranslation/api': patch
'gt': patch
---

Keep the created project ID on `ApiError.projectId` when indexing fails. The CLI reports how to use the existing project instead of creating another one. The SDK no longer retries a completed deletion when cleanup fails.
