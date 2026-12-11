import {
  pluginMetadata,
  qualifiedCapabilityId,
} from "@checkstack/automation-common";
import { logAction, notifyUserAction } from "./builtin-actions";
import { aiAnalyzeAction } from "./ai-action";
import {
  TIME_CRON_TRIGGER_ID,
  TIME_INTERVAL_TRIGGER_ID,
} from "./builtin-triggers";

/**
 * Qualified ids of the automation platform's own primitives, for templates
 * other plugins contribute. Derived from the definitions, so a template that
 * names them follows a rename at compile time.
 */
export const automationPrimitiveIds = {
  /** `automation.log`: write a line to the run log. */
  log: qualifiedCapabilityId({ pluginMetadata, id: logAction.id }),
  /** `automation.notify_user`: send a notification to one user. */
  notifyUser: qualifiedCapabilityId({ pluginMetadata, id: notifyUserAction.id }),
  /** `automation.ai_analyze`: run an AI analysis (needs an AI connection). */
  aiAnalyze: qualifiedCapabilityId({ pluginMetadata, id: aiAnalyzeAction.id }),
  /** `automation.open_problem`: open (or update) an automation problem. */
  openProblem: qualifiedCapabilityId({ pluginMetadata, id: "open_problem" }),
  /** `automation.close_problem`: close the problem an open_problem step opened. */
  closeProblem: qualifiedCapabilityId({ pluginMetadata, id: "close_problem" }),
  /** `automation.cron`: fire on a cron pattern (`config.cronPattern`). */
  cron: qualifiedCapabilityId({ pluginMetadata, id: TIME_CRON_TRIGGER_ID }),
  /** `automation.interval`: fire every N seconds (`config.intervalSeconds`). */
  interval: qualifiedCapabilityId({ pluginMetadata, id: TIME_INTERVAL_TRIGGER_ID }),
} as const;
