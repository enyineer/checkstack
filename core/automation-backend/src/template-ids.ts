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
import { PROBLEM_TRIGGER_IDS } from "./problem-triggers";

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
  /** `automation.problem_opened`: a problem opened (`trigger.payload` is the problem). */
  problemOpened: qualifiedCapabilityId({ pluginMetadata, id: PROBLEM_TRIGGER_IDS.opened }),
  /** `automation.problem_recovered`: a problem passed again and is recovering. */
  problemRecovered: qualifiedCapabilityId({ pluginMetadata, id: PROBLEM_TRIGGER_IDS.recovered }),
  /** `automation.problem_flapping`: a closed problem came back soon after closing. */
  problemFlapping: qualifiedCapabilityId({ pluginMetadata, id: PROBLEM_TRIGGER_IDS.flapping }),
  /** `automation.problem_closed`: a problem is over. */
  problemClosed: qualifiedCapabilityId({ pluginMetadata, id: PROBLEM_TRIGGER_IDS.closed }),
  /** `automation.problem_escalated`: a problem's severity rose. */
  problemEscalated: qualifiedCapabilityId({ pluginMetadata, id: PROBLEM_TRIGGER_IDS.escalated }),
} as const;
