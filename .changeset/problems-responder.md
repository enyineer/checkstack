---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": minor
---

A problem can have a responder: the person handling it. New `setProblemResponder` procedure (set, clear, or `onlyIfUnset`), guarded by the new "Assign problem responders" capability and the problem's read gate, with a timeline entry per change. Problems carry `responderUserId` and `responderName`, the problem page shows who is handling it, and a deleted user stops being a responder. A new migration adds the `responder_user_id` column.
