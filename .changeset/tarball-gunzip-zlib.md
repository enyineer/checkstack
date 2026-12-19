---
"@checkstack/backend": patch
---

Plugin and bundle tarballs are now un-gzipped with Node's zlib under a hard uncompressed-size cap before parsing. Bun's web `DecompressionStream` intermittently failed with "getWriter is not a function", which could reject a valid upload.
