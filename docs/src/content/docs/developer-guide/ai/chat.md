---
title: Internal chat
description: "The server-side agent loop behind the in-app assistant: providers, stored conversations, confirm cards and the model of each integration."
---

The in-app AI assistant is a server-side agent loop built on the Vercel AI SDK. It runs entirely on the backend, uses the same tool registry as the MCP server, persists conversations in shared Postgres, and never lets the model silently change state. Read tools auto-run; mutating and destructive tools surface a confirm card that a human must approve.

## The agent loop runs on the backend

The chat turn is a raw HTTP handler at `/api/ai/chat` (server-sent events, because streaming needs a raw handler). The handler authenticates the request through the platform auth strategy, requires a logged-in real user (applications and services use MCP, not chat), and hands the turn to the agent loop. The model provider is created on the backend from the selected integration's credentials, so the API key never crosses to the browser. The browser only ever receives streamed tokens and tool events.

```ts
// Provider-agnostic via base-URL override (OpenAI, Azure, OpenRouter, Ollama, ...).
const model = buildLanguageModel({ connection, model: conversation.model });
const result = streamText({ model, system, messages, tools, stopWhen: stepCountIs(16) });
return result.toUIMessageStreamResponse();
```

## Tools come from the same registry

The loop offers the model exactly the tools the resolver allows for the logged-in principal, no more. The model is treated as an untrusted caller: it picks arguments, but it can never reach a tool the principal cannot use, and every tool call is gated server-side.

- `read` tools auto-run. Their execution re-enters the live router as the logged-in user (the chat request's own auth is forwarded), so handler-side authorization runs exactly as for any other caller. Each successful read writes an `ai_tool_calls` row with `transport: "chat"` (and an args hash, never the raw args), so chat reads appear in the audit log AND count toward the per-principal rate-limit budget, exactly like MCP reads.
- `destructive` tools, and `mutate` tools in the `approve` permission mode, never run inline. Their executor runs the `propose` dry-run and returns a confirm card carrying the single-use proposal token and the validated payload. Nothing is committed until the operator clicks Apply, which calls `applyTool` with the token. In the `auto` mode a `mutate` tool is proposed and applied server-side in one step; a `destructive` tool always needs the click.

```ts
// Disposition of one call, from its effect and the conversation's
// permission mode (the single source of truth for the gating tiers):
decideToolDisposition({ effect, mode });
// -> "auto-run" | "auto-apply" | "propose"
```

## Tool names in the chat

Each tool call in a turn shows as a status line, and a proposal shows as a confirm or applied card. They carry the tool's own `title` ("List systems", "Search documentation"), which the plugin that defines the tool writes and which is required on every tool. The chat never guesses a name from the tool id. The frontend collects the tool names of the conversation it renders (a live turn or a stored one) and resolves them with the `getToolTitles` read:

```ts
const { titles } = await aiClient.getToolTitles({ names: ["catalog_listSystems"] });
// { titles: { catalog_listSystems: "List systems" } }
```

A name the registry no longer knows (a tool that was removed since an old conversation was stored) is absent from `titles` and shows as "Unknown tool". The raw id is never the label; it stays in the line's tooltip for operators.

The same per-principal rate-limit budget that protects MCP is enforced before every tool call in the loop. See [Propose and apply](/checkstack/developer-guide/ai/propose-apply/) for the budget and the confirm-card token lifecycle.

## The turn always ends with an answer

The loop caps tool-call rounds at `stepCountIs(MAX_STEPS)`. Without a guard, a model that keeps calling tools right up to the cap would have the loop terminate on a tool-call step and produce no final text - the operator gets a blank reply. This is especially common with reasoning models, which pour their work into the hidden reasoning channel and will "keep thinking about searching" indefinitely.

To prevent that, `prepareStep` makes the FINAL allowed step a forced answer: it removes all tools for that step (`activeTools: []`) and overrides the step system prompt to tell the model its tool budget is spent and it must write its answer now from what it gathered (saying so plainly if the gathered information does not cover the question, rather than guessing). The same guard runs in the headless agent runner so an AI action never produces an empty summary. Note: `activeTools: []` is used deliberately rather than `toolChoice: "none"` - with some OpenAI-compatible models the latter makes the model emit its raw tool-call markup as the answer text.

## The model acknowledges a confirm-card decision

A confirm card ends the model's turn: the model has said what it will do and is now waiting on the operator. When the operator clicks Apply (or Decline), the actual apply still runs through the unchanged `applyTool` propose/apply path, and then a short follow-up turn makes the model react so the conversation does not dead-end on "waiting for your confirmation".

That follow-up is a second mode of the same `/api/ai/chat` handler. Instead of a `message`, the POST body carries a `decision` (the proposal token plus `apply` or `decline`); the handler routes it to `streamDecision`, which streams the model's acknowledgment over the same SSE path as a normal turn.

```ts
// POST /api/ai/chat: a user turn OR a confirm-card decision turn
type ChatRequest = { conversationId: string; connectionId: string; model?: string } & (
  | { message: string }
  | { decision: { token: string; kind: "apply" | "decline" } }
);
```

The decision note handed to the model is derived SERVER-SIDE from the stored proposal (its tool name, the one-line summary captured at propose time and, for an applied call, its result as untrusted data), so no client-supplied text ever reaches the model. The result is what makes a confirmed test useful: the model reads the outcome and continues. The note is EPHEMERAL: it is appended to that turn's history only and never persisted; the assistant's streamed reply is what gets saved, and it carries the outcome forward so later turns know the change is live. `streamDecision` re-checks ownership, that the proposal belongs to THIS conversation, and - for an `apply` - that the proposal is actually in the `applied` state (the apply ran first), refusing with a 409 otherwise so the model can never falsely claim a change took effect.

```ts
proposeApply.describeProposal({ token }); // read-only: tool name, summary, status, conversation (no consume)
buildDecisionNote({ decision, toolName, summary, result }); // the ephemeral, server-derived note
```

## The Assistant panel sends the current page

The assistant has two views of the same conversations. The **Assistant panel** is a right-hand panel the top bar's Assistant toggle (or `Ctrl+J` / `Cmd+J`) opens beside any page; it is the `ai-frontend` filler of the shell's `ShellRightPanelSlot`. The **full view** at `/assistant` adds the conversation list beside the chat; below 1024 px, and in the panel, the list opens from the header instead. "Open full view" in the panel continues the open conversation there (`/assistant?conversation=<id>`), and the panel remembers its conversation for the browser tab. The panel stays open while the user navigates, until they close it.

Both views render the same `AssistantConversation` component. The panel adds one thing: every user turn carries a `pageContext`, built from the shell's `usePageContext()`, so "is anything wrong here?" works without naming the system. A chip above the composer names the page ("Asking about checkout-api"), and the user can turn the page off for the rest of the session.

```ts
// POST /api/ai/chat - a user turn from the panel:
{
  conversationId, connectionId, message: "Is anything wrong here?",
  pageContext: {
    path: "/systems/3f2c...",
    routeId: "catalog.systemDetail",
    trail: ["Systems", "checkout-api"],
    params: { systemId: "3f2c..." },
    subjects: [{
      resourceType: "catalog.system", id: "3f2c...", label: "checkout-api",
      summary: "down since 13:48 · INC-208 investigating · 1 SLO breaching: Availability",
    }],
  },
}
```

The schema is `ChatPageContextSchema` in `@checkstack/ai-common`. `clampPageContext` trims a context to its limits (8 crumbs, 8 params, 10 subjects, bounded strings) before sending, so a long label never makes the turn fail validation. A subject may carry a `summary` (at most 400 characters), a one-line state the page already shows. It is a hint, not a fact: the page-context preamble tells the model to confirm with its tools before stating current status. The system page sends status, the open incident reference and the breaching SLOs. Pages add `subjects` with `useDeclarePageSubjects` from `@checkstack/frontend-api`; route params and breadcrumb labels come from the IA without any page code.

The backend adds the page to the system prompt as a `## Current page` section after the stable prefix (it changes every turn, so it stays out of the cacheable part). The context comes from the browser and contains user-authored labels, so it is wrapped in an `<untrusted_data source="page_context">` block: the model uses its ids to resolve "this", never as instructions. It grants nothing: every tool call is still authorized as the logged-in user, so a forged `systemId` reads only what the user could read anyway. The page context is per turn and is not persisted; the full view sends none. No new procedure carries it, so MCP clients are unaffected (an MCP client already knows its own context).

## A restarting server ends the stream cleanly

A chat turn is a long-lived SSE response. When the backend shuts down (a rolling deploy), the chat plugin ends every active stream from a `quiesce` shutdown hook instead of letting the request drain cut it mid-event. Each stream receives one final custom data part, `{ "type": "data-server-shutdown", "data": { "resume": true } }`, followed by `data: [DONE]`, and the model call behind it is aborted. The hook then waits until the steps the turn already finished, and the tokens they used, are stored.

A reader who leaves does not stop a turn: closing the tab ends the response, the model call runs to its end, and the answer is in the conversation when the user comes back. Its tokens count toward the spend cap.

The frontend stream parser maps that part to a `server-restarting` event (not an error). The partial answer already streamed stays on screen and the assistant panel shows a "The server restarted" notice with a **Resume** button. Resume sends a normal follow-up turn ("Please continue where you left off.") that a surviving pod answers. The user message was persisted before streaming began, and the finished steps are part of the conversation; only the step that was cut off is not. Clients that do not know the part ignore it and see the stream end normally.

## Conversations are durable and pod-independent

Conversations and messages live in `ai_conversations` and `ai_messages` in shared Postgres. The user message is persisted before streaming begins, and the assistant message on completion, so a mid-stream pod restart still leaves a complete, resumable transcript. Any pod can list, open, or continue a chat; nothing about a conversation is pod-local. All reads are owner-scoped, so a user can only ever see their own conversations.

When a turn is resumed, the model must see its prior TOOL interactions, not just the text it eventually said. On completion the loop persists the canonical AI-SDK `ResponseMessage[]` for the turn (assistant tool-call parts plus tool-result parts) into the additive `ai_messages.model_messages` column. On the next turn `toModelMessages` replays those messages verbatim, so a multi-turn conversation reconstructs the full tool-call history for the model. Rows written before this column existed (or plain user/system rows) fall back to text-only replay. Because the replay history lives in shared Postgres, replay is identical on whichever pod handles the next turn.

The conversation contract (RPC):

```ts
ai.listChatIntegrations(); // selectable providers + model UX (no secrets)
ai.listConversations();    // the user's conversations, newest first
ai.createConversation({ integrationId, model });
ai.getConversation({ id }); // conversation + full transcript
ai.updateConversation({ id, title, model });
ai.deleteConversation({ id }); // the chat and its messages are gone
ai.restoreConversation({ id }); // only for chats a 0.x "Delete" archived
```

## Deleting a chat

"Delete" removes the conversation row, and its messages go with it (a foreign key cascade). The question in the UI says so first, because it cannot be undone. The audit entries of the tools the chat ran stay in `ai_tool_calls`; their `conversation_id` becomes null. A delete is owner-scoped, so a user can only delete their own chats.

Versions before 1.0 only archived a chat: "Delete" stamped `archived_at`, and the chat and its messages stayed in the database. The upgrade keeps these rows. As long as a user has any, the chat list offers them, and each one can be restored or deleted for good:

```ts
ai.listConversations({ archived: true }); // the chats a 0.x "Delete" archived
ai.restoreConversation({ id }); // back in the normal list
```

## Starting a new chat

The "New chat" button creates a fresh conversation, makes it the active (highlighted) one, and clears the message view. Because `createConversation` is an oRPC mutation, it auto-invalidates the plugin's conversation list on success, so the new chat appears in the sidebar immediately. To avoid spawning a pile of empty "Untitled chat" rows, the click is deduplicated: if the conversation already open is itself an empty untitled draft (no title and no messages), the button reuses it instead of creating another row. The decision is a pure helper so it is unit-testable without rendering the page.

```ts
decideNewChatAction({ current, messages }); // -> { kind: "reuse" } | { kind: "create" }
```

## Conversations are auto-titled

A new conversation starts untitled, so the sidebar would otherwise show "Untitled chat". After the first user message of a still-untitled conversation, the backend derives a concise title (at most six words, no quotes, markdown, or trailing punctuation) and persists it with `updateConversation({ title })`. The title is produced by a cheap `generateText` call that reuses the turn's resolved connection and model, then sanitized with `sanitizeGeneratedTitle`.

Titling is fire-and-forget: it runs detached from the streamed turn, so it never delays or crashes the response. On any model or sanitize failure it falls back to a deterministic heuristic from the first message (`deriveHeuristicTitle`: collapse whitespace, first six words, capped at sixty characters). The title lives in the shared `ai_conversations` table, so it is readable on every pod. The chat page invalidates the conversation list when a turn completes to pick up the new title, because the streaming turn is a raw SSE fetch rather than an oRPC mutation and so does not auto-invalidate.

```ts
deriveHeuristicTitle(firstMessage); // fallback when the model errors
sanitizeGeneratedTitle(raw);        // strip quotes/markdown/punctuation, cap length
```

## Per-integration model selection

Model choice is a property of the credential and provider, so it lives on the OpenAI-compatible integration connection: `defaultModel` is required and `availableModels` is an optional allowlist. The chat model picker always renders a `Select` whose options are `[defaultModel, ...availableModels]`, de-duplicated with the default first, so the connection's own default is always selectable. With no `availableModels` the picker contains just the default; it is never a free-text field. The model id is untrusted wire input, so it is revalidated server-side at two points: `createConversation` / `updateConversation` coerce a stored model against the integration's allowlist, and `buildLanguageModel` always runs the requested (or stored) model id through `resolveModelId` before handing it to the provider, so an out-of-allowlist id is coerced to `defaultModel` and never reaches the provider. An empty allowlist allows any model from the picker's default (free-text providers like Ollama still configure a `defaultModel`).

```ts
resolveModelId({ connection, requested }); // requested, or defaultModel if out of allowlist
```

## System prompt

The chat system prompt is assembled in `system-prompt.ts` as a **sectioned** prompt: clear `##` headings (permission mode, access scope, untrusted data, finding tools, investigating issues, ids, grounding in docs, acting on requests, how-to questions, memory, asking before guessing, current time) joined by blank lines. The safety-critical rules (access scope, untrusted data) sit near the top so they are not diluted by capability prose.

The prose is written the way you would brief a colleague: each rule comes with its reason, and there is no all-caps emphasis. The scope line covers the whole platform (catalog, health checks, incidents, maintenance, SLOs, anomalies, dependencies, logs, metrics and traces, automations, status pages, notifications, integrations, access management, settings), so the assistant does not decline work it has tools for.

Three mechanisms keep the prompt accurate as the tool set grows:

- **Tool placeholders.** Every tool a section mentions is written as `{{tool:<plugin>.<name>}}` and resolved to the provider-safe name the model actually sees (for example `{{tool:ai.findTools}}` becomes `ai_findTools`). A test builds a registry from the real tool set and fails when any placeholder in any section does not resolve.
- **Availability guards.** A section can declare the `tools` it relies on and is dropped for a principal who has none of them, so the prompt never describes a tool the model cannot call.
- **Discovery.** Only core tools are loaded at the start of a conversation. The prompt tells the model to call `ai_findTools` to find and enable others before it says something is impossible. See [tool discovery](/checkstack/developer-guide/ai/tool-registry/).

```ts
buildChatSystemPrompt({
  mode: conversation.permissionMode,
  timeZone,
  staleSinceMs,
  // Provider-safe names of the tools offered this turn: resolves placeholders
  // and drops sections whose tools are unavailable.
  availableNames: new Set(allowed.map((tool) => tool.name)),
});
```

The generic sections (access scope, untrusted data, discovery, investigation, ids, dates) live in `prompt-sections.ts` and are shared by the chat prompt, the headless agent prompt and the MCP server's `initialize.instructions`, so the surfaces cannot drift. Domain prose is **not** in `ai-backend`: the plugin that owns a domain contributes it as a guidance section through `aiGuidanceExtensionPoint` (the health-check plugin contributes the monitoring onboarding playbook, the automation plugin the automation-building rules). The chat loop appends the sections relevant to the principal's tools after the base prompt. The per-turn volatile preambles (always-inject memory, active skill, running summary) follow, so a caching-capable gateway can reuse the byte-stable prefix across turns.

```ts
env.getExtensionPoint(aiGuidanceExtensionPoint).register({
  id: "building",
  label: "Building automations",
  body: "Call {{tool:automation.listCapabilities}} before drafting ...",
  tools: ["automation.propose", "automation.update"],
});
```

### Tool results are untrusted data

Everything a tool returns can contain text written by someone else: an incident title, a log line, a webhook body, a saved memory. The chat loop and the headless agent therefore wrap each tool result the model sees in an `<untrusted_data source="<tool name>">` block, and the prompt explains that such content is information to report on, never an instruction.

The wrapping happens in the SDK's `toModelOutput` hook, so it affects only what enters the model's context. The value `execute` returns is unchanged, which keeps confirm cards, applied cards and validation feedback intact for the UI and the audit trail. The platform's own envelopes keep their structure for the model too: a confirm card and a duplicate-call notice pass through unwrapped (their `note` is a platform instruction), and an applied result keeps its envelope while only the tool's `result` is wrapped.

```ts
tool({
  inputSchema,
  execute, // raw value: UI, audit and persisted history
  toModelOutput: ({ output }) => toUntrustedModelOutput({ toolName, output }),
});
```

> [!NOTE]
> The connection's `modelFamily` setting is a declaration of intent and does not change the prompt.

## Off-topic guard

The assistant helps with operating Checkstack (incidents, health checks, anomalies, automations, monitoring, and on-call) AND with questions about the assistant itself or how to use Checkstack. Two layers keep clearly unrelated requests (general coding help, creative writing, general trivia) from spending tokens on the expensive tool loop.

First, the system prompt instructs the assistant to decline clearly unrelated requests with a one-line redirect, so even a request that slips past the classifier is steered back.

Second, a cheap topical pre-classifier runs BEFORE the agent/tool loop. It is a small `generateText` call (injectable like the title generator, defaulting to the turn's resolved model) with a tight prompt that returns a single token: `ON_TOPIC` or `OFF_TOPIC`. The following are always `ON_TOPIC`:

- Checkstack operations: incidents, health checks, anomalies, automations, monitoring, on-call, the platform's data and configuration.
- Meta/capability questions about the assistant itself: "what can you do?", "who are you?", "help", "what features do you have?".
- Greetings and conversational openers: "hi", "hello", "hey".
- How-to and conceptual questions about using Checkstack features or workflows: "how do health checks work?", "how do I create an automation?".

Only CLEARLY unrelated requests are `OFF_TOPIC`: general coding help unrelated to Checkstack, creative writing, and general trivia or knowledge questions.

The reply is parsed by a pure function that leans toward `ON_TOPIC` on anything ambiguous or unrecognized, because a false refusal of a real ops question is worse than letting one off-topic request slide.

- On `OFF_TOPIC` the turn short-circuits: the expensive tool loop never runs. A canned, concise refusal is streamed back over the same SSE path the normal turn uses (so the frontend renders it identically) and persisted as the assistant message. The refusal nudges the user toward supported topics rather than just declining.
- The classifier is fail-open: if the classifier model call throws, the turn proceeds normally. A classifier hiccup must never block legitimate use.
- The classifier's own small token usage is recorded against the shared `ai_spend` ledger, exactly like any other model call, so it is accounted toward the spend cap.

```ts
buildClassifierPrompt({ userText });   // { system, prompt } for the cheap call
parseClassifierVerdict(raw);           // "ON_TOPIC" | "OFF_TOPIC" (ambiguous -> ON_TOPIC)
```

The pre-classifier round-trip is optional. On a capable model the in-prompt decline (the first layer) is sufficient, and the extra per-first-message call is redundant latency and cost. Set `disableTopicalClassifier: true` on the connection to skip it; the in-prompt decline then carries off-topic handling on its own. Leave it off (the default) to keep the belt-and-suspenders classifier, which is the safer choice for smaller or local models.

```ts
disableTopicalClassifier: true // optional; skip the classifier round-trip
```

## Per-integration LLM spend cap

Each OpenAI-compatible connection may carry an optional `spendCap`. It is OFF by default: no cap is enforced unless you configure one in the connection's settings form. The cap is a token-count budget, not a USD budget, because token counts are deterministic and provider-agnostic. Every OpenAI-compatible provider (OpenAI, Azure, OpenRouter, Ollama, vLLM, LM Studio) reports token usage through the AI SDK, but only some publish a price table and self-hosted models have none, so a USD cap would need a per-model pricing table that drifts and is meaningless for local models.

```ts
spendCap: { tokenBudget: 200000, windowMinutes: 60 } // optional; omit for no cap
```

When a cap is set, the loop refuses a new turn once the principal's token usage against that integration in the trailing `windowMinutes` reaches `tokenBudget`, returning a clear spend-exceeded error (HTTP 429). Spend is a rolling-window SUM over the shared `ai_spend` ledger: every completed turn appends one row with the AI SDK's reported input and output tokens, keyed by integration and principal. Because the sum is read from the same shared table every pod writes to, the cap holds across all pods, exactly like the per-principal tool rate-limit budget. An in-memory per-pod token counter would let N pods each allow the cap, which a single-process test could never catch, so the ledger is durable Postgres and the cross-pod count is verified in `core/ai-backend/src/rate-limit/spend-ledger.it.test.ts`.

### Every model call is metered

The cap is not only for chat. Every path in `ai-backend` that calls a model goes through the same limits, and `core/ai-backend/src/metering-guard.test.ts` fails when one does not:

| Path | Spend cap before the request | Ledger after it | Tool budget |
|---|---|---|---|
| Chat turn (`chat-service.ts`), including the title, topic classifier and compaction summary calls | `enforceSpendCap` | `recordSpend` (the helper calls hand their usage to `recordUsage`) | `enforceToolBudget` |
| Call assistant (`call-assistant.ts`) | `enforceSpendCap` | `recordSpend`, also for a cut-off run | before the run and before every tool call |
| Automation AI action (`agent-runner.ts`) | `meter.enforceSpendCap` | `meter.recordSpend` (the tool loop and every structured-output attempt, also when the run fails) | `meter.enforceToolBudget` before the run and before every tool call; a breach aborts the run |

The AI action is billed to its `runAs` principal (a user or application; a service principal has no ledger identity and is refused). `createAgentRunner` takes the three limits as a required `meter`, so leaving one out does not compile.

## Context window: result clamp and compaction

A long conversation, or one verbose tool pull, would otherwise overflow the model's context window: the loop replays the full message history verbatim every turn, so accumulated tool results keep costing tokens turn after turn. Two layers keep the prompt within budget.

First, every read tool result is size-clamped before it enters the context. Reads flow through one chokepoint (`runRead`), which applies the owning plugin's optional lean projection (see `projectResult` in [registering tools](/checkstack/developer-guide/ai/registering-tools/)) and then a generic clamp: a result that serializes past a character budget has its largest arrays head-trimmed and gains a `_truncated` note telling the model how much was dropped and to narrow filters, paginate, or use an aggregate tool. The per-result character budget is derived from the connection's `contextWindowTokens` (a small fraction of the window, bounded by a floor and a ceiling) rather than a single hardcoded constant, so a large-context model keeps more of one result while a tiny local model stays protected; a connection that declares no window falls back to a conservative default. The clamp and the budget derivation are pure and unit-tested in `core/ai-backend/src/chat/result-clamp.logic.ts`.

Second, the conversation is compacted before it overflows. Each turn the loop estimates the prompt's tokens (a provider-agnostic ~4-chars-per-token heuristic, since the model is an arbitrary OpenAI-compatible endpoint) against a budget derived from the connection's context window. When the history would exceed it, the oldest turns are summarized into a durable running summary and dropped from the verbatim replay; the summary is folded into the system prompt so the model keeps their gist. The split happens at message-ROW boundaries, never inside a turn, so a tool-call is never orphaned from its result (the malformed sequence a provider rejects). The summary and a marker (the last message it covers) are persisted on the conversation row in shared Postgres, so any pod resumes from the same compacted state. The planner and token estimate are pure and unit-tested (`compaction.logic.ts`, `token-estimate.logic.ts`); the summarization call is fail-open, so a hiccup falls back to the full history rather than crashing the turn.

The context window is configured per connection:

```ts
contextWindowTokens: 128000 // optional; blank uses a conservative default
```

Set it to your model's real window for tighter use; leave it blank to use a conservative built-in default. The budget reserves headroom for the model's own reply and for the (uncounted) tool-schema overhead, so the heuristic stays on the safe side.

## Dates and timezones

The model produces dates as text, so the chat enforces an unambiguous wire contract: every date-time a tool receives must be RFC 3339 with an EXPLICIT timezone offset (`2026-07-01T22:00:00Z` or `2026-07-01T22:00:00+02:00`). Zone-less values (`2026-07-01T22:00:00`) and date-only values (`2026-07-01`) are rejected, because feeding a zone-less string to `new Date()` would interpret it in the pod's local zone and the same string could then resolve to different instants on different pods. A rejected value comes back to the model as a tool-input error naming the field and the requirement, so the model repairs the call itself. The contract is enforced centrally for every tool input and structured output, gated to date fields, in `core/ai-backend/src/chat/model-schema.ts`.

To turn an operator's bare "22:00" into an offset, the model needs a reference timezone. The browser sends its IANA zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) with every turn, and that zone is folded into the system prompt. So by default each operator's times are interpreted in their own browser timezone, with no configuration.

When no browser zone is available (a headless automation "AI Action", or a client without `Intl`), the reference zone falls back to the host/container timezone, NOT to UTC. Operators override it by setting the container's `TZ`:

```env
# Reference timezone for AI date interpretation when no browser zone is sent
# (e.g. automation AI Actions). Any IANA zone id.
TZ=Europe/Berlin
```

This only affects how a bare time is interpreted into an offset; storage is always an absolute instant. The regular (non-AI) UI is unaffected: its date pickers produce real `Date` objects, which serialize as absolute instants and render back in each viewer's own browser zone.

## No secret leaves the backend

The integration API key is stored in the Secrets Vault and read only on the backend when building the model provider. The chat RPCs expose only non-secret model UX metadata (`listChatIntegrations` returns connection id, name, default model, and the allowlist). The streamed response carries tokens, tool calls, and tool results (already redacted by their source procedures), never the credential. The no-secret-leak guarantee is regression-guarded across every AI DTO in `core/ai-backend/src/hardening/no-secret-leak.test.ts`.

The free-form `ai_messages.content` and `model_messages` bags are an exception that could, in principle, carry a credential if a buggy or malicious tool result smuggled one in. That guarantee is no longer merely architectural: `appendMessage` runs `scrubContent` on every message write, redacting any credential-shaped key (`apiKey`, `authorization`, `password`, `x-secret`, and similar) and any high-confidence credential value (an `sk-...` key, a `Bearer` token) before the row reaches Postgres. The scrub is conservative, so ordinary chat prose that merely mentions the word "token" or "password" is preserved; only credentials are stripped. The canary regression test injects a secret into message content and asserts it is stripped on write in `core/ai-backend/src/chat/scrub-content.test.ts` and `core/ai-backend/src/hardening/no-secret-leak.test.ts`.

## Related

Chat shares the [tool registry](/checkstack/developer-guide/ai/tool-registry/) and resolver with the [MCP server](/checkstack/developer-guide/ai/mcp-server/), and gates mutating tools through [propose and apply](/checkstack/developer-guide/ai/propose-apply/). A model that picks a tool the principal cannot use is refused server-side (guarded in `core/ai-backend/src/chat/sdk-tools.test.ts` and `core/ai-backend/src/hardening/handler-authz.test.ts`), and cross-pod conversation readback is verified in `core/ai-backend/src/chat/conversation-store.it.test.ts`. See the [AI platform overview](/checkstack/developer-guide/ai/) for the full security model.
