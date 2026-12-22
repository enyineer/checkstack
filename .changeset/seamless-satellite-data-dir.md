---
"@checkstack/satellite": patch
---

Scripts with npm packages run on satellites started from the official images. The images had no data directory the satellite may write to, so every sync of the script packages failed with "permission denied" and such scripts could not load their packages. The images now set `CHECKSTACK_DATA_DIR=/app/data`, like the core image; mount a volume there to keep the packages when the container is replaced.
