# Linting

Always run "bun run lint" in the project root after you've made changes to make sure that you're not breaking any linter rules. If there are linter errors, fix them before considering your changes done.

Always run "bun run typecheck" in the project root after you've made changes to make sure that you're not breaking any type checks. If there are type check errors, fix them before considering your changes done.

Setting "eslint-disable-next-line @typescript-eslint/no-explicit-any" is STRICTLY FORBIDDEN. NEVER USE "any" as an explicit type!

# Validation

When type-checking or validation of a type is necessary, ALWAYS use the library "zod" and write zod-schemas.

# Code structure

ALWAYS keep the code well structured and modular.

ALWAYS use typed objects for function arguments, try to avoid positional arguments. ALWAYS use object destructuring in functions to destructure the "props" given to the function.

# Count plurals

A count in UI or message text goes through `countLabel({ count, singular, plural? })` from `@checkstack/common`,
never a hard-coded plural: `{data.total} runs` prints "1 runs". `scripts/count-plurals.test.ts` fails on a count
interpolation followed by a plural noun in a frontend or common source; fix every hit, there is no allowlist.

# Opaque surfaces

Card-like containers (anything with a border/rounded box holding content)
must declare their OWN opaque background (`bg-card`, `bg-surface`,
`bg-surface-inset`, ...) - NEVER rely on inheriting the page behind them.
Several pages render decorative backdrops (e.g. the detail pages' grid
pattern); a bordered box without a background lets the backdrop bleed through
the content, which badly hurts readability. A component styled inside an
opaque parent (a Dialog, a Card) may look fine there and still be broken the
first time someone mounts it on a page - so the container itself carries the
background. Translucent backgrounds (`bg-*/50`) are only acceptable for
accents INSIDE an already-opaque surface, never for the surface itself.

# Frontend query invalidation

Every oRPC `useMutation()` already invalidates its owning plugin's
queries on success — do NOT add manual `refetch()` / `invalidateQueries`
calls for queries in the same plugin. For mutations that affect a
*different* plugin's data, explicitly call `refreshPlugin(OtherApi)`
(from `usePluginQueryInvalidation()`) in `onSuccess`. Editor pages that seed local state from a query once (e.g.
via `useInitOnceForKey`) MUST set `gcTime: 0` on the loader query —
otherwise stale-while-revalidate races the one-shot init and reopened
editors show pre-mutation data. Full rationale: see
`docs/src/content/docs/developer-guide/frontend/query-invalidation.md`.

# Never show raw ids

A record's id (UUID) is never the visible label of that record: not as text, not
in a `label`/`title`/`aria-label`, and never as a `name ?? id` fallback. Resolve
the name (batched per list), show a neutral placeholder while loading and
"Unknown <thing>" when the record is missing. A raw identifier that is meant to
be read (request id, token, plugin id in dev tools) goes through `<IdText>` or
`<CopyableValue>` from `@checkstack/ui`. Enforced by the lint rule
`checkstack/no-raw-id-display` and the E2E id-leak guard; see
`docs/src/content/docs/developer-guide/frontend/ui-guards.md`.

# Form layout

Fields must line up by construction, never by tuning pixels. Use `Label` /
`FormRow` for every label (NEVER a raw `<label>`), put side-by-side fields in
`FormGrid` with `FormRow` children (NEVER a hand-rolled `grid-cols-N` / `flex`
row of labeled controls), and NEVER put an `h-*` class on a control: every
single-line control shares one height (`controlHeight`), and `controlSize="sm"`
is the dense variant. No native `<datalist>` / `list=`: use `Select`,
`ResourcePicker` or `SuggestInput`. Enforced by `scripts/form-layout.test.ts`;
see `docs/src/content/docs/developer-guide/frontend/form-layout.md`.

# Words

One pair of words for everything Checkstack creates: **New X** opens the
editor (page button, empty state, title) and **Create X** saves it. **Add X**
only puts a thing that already exists on a list, or adds a row to the form in
front of you. The submit of an edit says **Save changes**, and an editor is
titled with the name of the thing it edits (`editorTitle`).
`scripts/create-verbs.test.ts` enforces this.

A sentence many pages say comes from its helper, never from a hand-written
copy: `loadErrorText`, `requiredMessage`, `doneText`, `CHANGES_SAVED`
(`@checkstack/common`), `NoValue` and the questions of `useConfirm()`
(`@checkstack/ui`). `scripts/shared-sentences.test.ts` enforces this. Write
American English, in comments and names too.
