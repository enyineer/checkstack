---
"@checkstack/common": minor
---

`userFacingError` and `userFacingErrorText` turn any failed request into a sentence for people, with the raw text apart. `isUnreachableError` and `isDefinitiveError` say whether trying again can help. `egressErrorText` words a failed outgoing connection. A failed connection test never answers with a system code any more: the sentence is the `message`, the code is under `details`.
