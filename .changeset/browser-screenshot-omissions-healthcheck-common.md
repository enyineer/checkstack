---
"@checkstack/healthcheck-common": minor
---

Add the `imageOmitted` capture section and the shared image-capture limits (`CAPTURE_IMAGES_MAX_COUNT`, `CAPTURE_IMAGES_MAX_BYTES`, `IMAGE_OMISSION_REASONS`, `ImageOmissionSchema`), so the producer's budgets and the run store's cap read the same numbers and a missing picture always carries a reason. The run envelope turns an omitted image into a placeholder body section.
