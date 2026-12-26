---
"@checkstack/ai-backend": major
---

The automation AI action is metered like chat and the call assistant. `createAgentRunner` takes a required `meter` (spend cap, spend ledger, tool budget): the connection's per-principal spend cap is enforced before the run, the tokens of the tool loop and of every structured-output attempt are written to the shared `ai_spend` ledger (also when the run fails or is cut off), and every tool call counts against the per-principal tool budget, whose breach aborts the whole run. The run is billed to its `runAs` principal; a service principal has no ledger identity and is refused. The conversation title call is metered too (its usage goes to the ledger and it is capped at 60 output tokens).

A guard test (`metering-guard.test.ts`) scans ai-backend for every file that imports a model function and fails unless it is a registered entry point (chat, call assistant, AI action runner: spend cap, ledger and tool budget) or a turn helper whose usage chat-service records, so a new unmetered model call cannot ship.

State and scale: no new state; the limits read and write the existing shared `ai_spend` and `ai_tool_calls` tables, so they hold across pods.

BREAKING CHANGES:

- `createAgentRunner` requires a `meter: AgentRunnerMeter` (`enforceSpendCap`, `recordSpend`, `enforceToolBudget`). A caller that built a runner without it must pass the platform's limits (see how `index.ts` wires them). `AgentRunnerMeter`, `AgentRunUsage` and `meteringPrincipal` are new exports.
- An AI action run as a `service` principal is refused (it has no spend ledger identity); runs as a user or an application are unchanged.
