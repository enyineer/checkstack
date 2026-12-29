import {
  pluginMetadata,
  qualifiedCapabilityId,
} from "@checkstack/automation-common";

/**
 * Qualified ids of the automation platform's own primitives, for templates
 * other plugins contribute. The local ids are pinned to the
 * definitions by a test in automation-backend.
 */
export const automationPrimitiveIds = {
  /** `automation.log`: write a line to the run log. */
  log: qualifiedCapabilityId({ pluginMetadata, id: "log" }),
  /** `automation.notify_user`: send a notification to one user. */
  notifyUser: qualifiedCapabilityId({ pluginMetadata, id: "notify_user" }),
  /** `automation.ai_analyze`: run an AI analysis (needs an AI connection). */
  aiAnalyze: qualifiedCapabilityId({ pluginMetadata, id: "ai_analyze" }),
  /** `automation.open_problem`: open (or update) an automation problem. */
  openProblem: qualifiedCapabilityId({ pluginMetadata, id: "open_problem" }),
  /** `automation.close_problem`: close the problem an open_problem step opened. */
  closeProblem: qualifiedCapabilityId({ pluginMetadata, id: "close_problem" }),
  /** `automation.cron`: fire on a cron pattern (`config.cronPattern`). */
  cron: qualifiedCapabilityId({ pluginMetadata, id: "cron" }),
  /** `automation.interval`: fire every N seconds (`config.intervalSeconds`). */
  interval: qualifiedCapabilityId({ pluginMetadata, id: "interval" }),
  /** `automation.problem_opened`: a problem opened (`trigger.payload` is the problem). */
  problemOpened: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_opened",
  }),
  /** `automation.problem_recovered`: a problem passed again and is recovering. */
  problemRecovered: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_recovered",
  }),
  /** `automation.problem_flapping`: a closed problem came back soon after closing. */
  problemFlapping: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_flapping",
  }),
  /** `automation.problem_resolved`: a problem is over (formerly `problem_closed`). */
  problemResolved: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_resolved",
  }),
  /** `automation.problem_escalated`: a problem's severity rose. */
  problemEscalated: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_escalated",
  }),
  /** `automation.problem_unmuted`: the silence of an open problem ended. */
  problemUnmuted: qualifiedCapabilityId({
    pluginMetadata,
    id: "problem_unmuted",
  }),
} as const;
