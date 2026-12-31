---
"@checkstack/oncall-goalert-backend": patch
---

GoAlert shifts of one person that overlap (a schedule with several rotations or restrictions) are merged into one shift, while different people who overlap stay separate. Covered by the protocol integration test with a restricted second rotation.
