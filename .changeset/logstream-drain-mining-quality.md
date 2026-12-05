---
"@checkstack/logstream-backend": minor
"@checkstack/logstream-common": minor
"@checkstack/logstream-frontend": minor
---

Improve log pattern mining (Drain) on real-world data.

- **Stable pattern ids through refinement (bug fix).** A pattern's id is now fixed when its cluster is born and kept when the template generalizes. Previously the id was re-derived from the refined template, so e.g. `tRPC BAD_REQUEST partyRouter.getHistory` (count 1) and `tRPC BAD_REQUEST <*>` (count 1) existed side by side after two lines: the old row was orphaned with its counts, and mutes, hides, severity overrides and health checks pinned to it stopped matching. Hydration also folds such legacy orphan rows into their generalization so they stop winning exact matches.
- **Multi-line bodies mine their first line.** New per-stream setting `patternMiningScope` (`firstLine` | `fullBody`, default `firstLine`, under Settings > Pattern mining). Stack traces and `console.error(obj)` dumps no longer fan out into one pattern per stack depth; the full body is still stored and sampled. A body whose first line is only an opening bracket (pretty-printed JSON) is mined in full. `maskLine` and `testPattern` previews honour the setting.
- **Identifier-like quoted strings stay literal** (`'partyRouter.getHistory'`, `"user.created"`), so they can discriminate patterns. Quoted values with whitespace or a digit after a separator are still masked.
- **Generated ids are masked** (Prisma cuid/cuid2, nanoid-style keys), including behind a prefix: `party:cmx8strqu01nlnm01462pr2ph` becomes `party:<*>`.

Existing streams switch to `firstLine` mining and the new masking rules on upgrade: lines whose masked form changes (multi-line bodies, quoted identifiers, generated ids) start new patterns, and the previous ones age out under retention.
