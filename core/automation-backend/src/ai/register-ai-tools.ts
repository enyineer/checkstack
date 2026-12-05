import type { RegisteredAiTool } from "@checkstack/ai-backend";
import { createAutomationProposeTool } from "./automation-propose";
import { createAutomationUpdateTool } from "./automation-update";
import { createAutomationDeleteTool } from "./automation-delete";
import {
  createAutomationListCapabilitiesTool,
  createAutomationGetCapabilitySchemaTool,
} from "./automation-capabilities";
import {
  createAutomationGetScriptContextTool,
  createAutomationTestScriptTool,
} from "./automation-script-tools";
import { createAutomationListServiceAccountsTool } from "./automation-service-accounts";
import { createAutomationListConnectionsTool } from "./automation-connections";
import { createAutomationResolveOptionsTool } from "./automation-action-options";

export { buildAutomationGuidance } from "./guidance";

/**
 * The automation plugin's AI tools, registered into the AI registry via
 * `aiToolExtensionPoint` from this plugin's own init - NOT centralized in
 * ai-backend. This is the canonical pattern any plugin (first- or third-party)
 * uses to contribute AI tools without ai-backend depending on it.
 *
 * The propose/update/delete tools are propose/apply-gated mutating tools
 * (create/update are `mutate`; delete is `destructive`, so always confirm-gated).
 * They use the USER-SCOPED client passed at call time, so handler-side
 * authorization (access rules AND per-resource/team scope) applies; the resolver
 * gate + the propose/apply re-check at propose AND apply time add further
 * authority. The capability tools are `read`-effect introspection of the
 * automation registries, gated by the automation read rule.
 *
 * The script-context tools (`automation.getScriptContext`,
 * `automation.testScript`) are `read`-effect: the former is a pure extraction
 * from the generated SDK editor bundle; the latter fans the draft out to the
 * automation test RPC's fail-closed sandbox without persisting anything. Both
 * are gated by the automation manage rule (the same rule that gates the
 * automation editor + the underlying script test RPC).
 *
 * The discovery tools (`automation.listServiceAccounts`,
 * `automation.listConnections`) are `read`-effect introspection that stop the
 * model fabricating values it must source from the platform: the former lists
 * the service accounts the caller may bind as a `runAs` (so the model never
 * invents one), the latter lists configured integration connection ids (so the
 * model references a real `connectionId` instead of hand-rolling a URL/token).
 * Both fan out through the user-scoped client and are gated by the automation
 * read rule.
 *
 * `automation.resolveActionOptions` completes the discovery set: it resolves a
 * dynamic-option (cascading dropdown) field's valid values - e.g. a Jira
 * action's projectKey / issueTypeId / priorityId - live from the connection, so
 * the model picks a real value instead of guessing one the editor would have
 * constrained. Provider-agnostic (reads the field's resolver + dependencies from
 * the action schema) and gated by the automation read rule.
 */
export function buildAutomationAiTools(): RegisteredAiTool[] {
  return [
    createAutomationProposeTool(),
    createAutomationUpdateTool(),
    createAutomationDeleteTool(),
    createAutomationListCapabilitiesTool(),
    createAutomationGetCapabilitySchemaTool(),
    createAutomationGetScriptContextTool(),
    createAutomationTestScriptTool(),
    createAutomationListServiceAccountsTool(),
    createAutomationListConnectionsTool(),
    createAutomationResolveOptionsTool(),
  ];
}
