# AI parity: every UI surface has an AI-friendly representation

Anything a user can see, build or change in the UI, an AI agent (the built-in
chat assistant AND an external client over MCP) must be able to do too, with the
same permissions and the same validation. A new UI surface is not done until an
agent can **discover**, **understand**, **propose** and **edit** it.

## The four requirements

1. **Discoverable.** Every procedure the surface calls declares `meta.ai`
   (`{ effect, description }` - a mutate/destructive effect GENERATES the
   mutation tool, its dry run and its confirm card (`preview`) from the procedure
   itself - `{ handTool: <AiToolRef> }` for a cross-procedure workflow, or a deliberate
   `{ exclude }` with a reason). Descriptions use words a user would search for,
   so `ai.findTools` ranks them. If the surface is built from pluggable parts
   (data sources, widgets, strategies, collectors, actions), expose a read tool
   that lists the parts available on THIS instance - never hard-code the list in
   prose.
2. **Understandable.** Each part an agent can configure is described as data:
   its input as a zod schema (served as JSON Schema), a complete example, and
   how to find the ids it needs, naming the discovery tools with
   `{{tool:<plugin>.<name>}}` placeholders. Contribute a guidance section
   (`aiGuidanceExtensionPoint`) that says how to do the task well: the tool
   chain (discover -> draft -> propose), best practices and common mistakes.
3. **Proposable.** Creating something non-trivial goes through a
   `mutate` tool with a `dryRun` that validates the WHOLE draft against the live
   registries (the same rules the UI enforces) and returns a readable summary,
   so the user confirms it on a card before anything is written. Reject an
   invalid draft with every issue at once, each with a path and a fix.
4. **Editable the same way.** Updating an existing object uses the same propose
   tool (or a sibling) with a before -> after `diff`, so an agent can read the
   current state, change part of it and propose the change.

## Where the descriptions live

Keep ONE definition for UI and AI. Put the schema and its AI guide in the
owning plugin's `*-common` package; the frontend renders from it and the backend
registers the same object for agents (see `dependencies.md` for the extension
point pattern). A frontend-only schema is a smell: the backend cannot describe or
validate what it cannot see.

## Checks

- `bun run check:ai-exposure` - every contract procedure declares `meta.ai`.
- `bun run check:ai-surface` - the real tool set builds; add a new backend that
  registers hand-authored tools or guidance to `HAND_AUTHORED_SOURCES` in
  `scripts/check-ai-surface.logic.ts`.
- Test the `dryRun` validation (valid draft, each kind of invalid draft) and the
  discovery tool's output.

Reference implementations: `healthcheck.propose` + healthcheck guidance,
`automation.propose`, and `dashboards.getBuildingBlocks` + `dashboards.propose`.
