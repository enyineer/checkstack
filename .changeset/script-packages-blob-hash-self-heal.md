---
"@checkstack/script-packages-backend": patch
---

Fix the startup "Blob integrity check failed" reconcile error. The installer stamped each manifest entry with the hash of a freshly rebuilt archive (tar is not byte-deterministic) while the content-addressed store kept the originally published bytes, so hosts rejected the stored blob. Installs now stamp the hash of the blob actually held in the store, and a startup reconcile that hits a stale-manifest hash mismatch logs a warning, re-installs to re-stamp the manifest, and retries once (a mismatched blob is never accepted).

Also fix packing scoped packages (`@scope/name`) on hosts with bsdtar (macOS), where a leading `@` operand was read as an archive reference and made every install containing a scoped package fail.

The startup backstop now also retries an install left in `error` (or stuck `installing` after a crashed pod) once per boot, guarded by the installer advisory lock so multiple pods never stampede, instead of staying broken until someone clicks "Install now".
