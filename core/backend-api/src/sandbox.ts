/**
 * `@checkstack/backend-api/sandbox`: running user-authored scripts.
 *
 * The ESM and shell script runners, the sandbox policy they enforce and the
 * reporting types a caller shows. The sandbox builders (rootless launcher
 * scripts, nftables rules, environment guards) are internals of the runners and
 * are not exported.
 */
export {
  defaultEsmScriptRunner,
  type EsmScriptRunResult,
  type EsmScriptRunOptions,
  type EsmScriptRunner,
} from "./esm-script-runner";
export {
  defaultShellScriptRunner,
  type ShellScriptRunResult,
  type ShellScriptRunOptions,
  type ShellScriptRunner,
} from "./shell-script-runner";
export { trackSubprocess } from "./tracked-subprocess";
export {
  runSandboxedProcess,
  type SandboxedProcessResult,
  type SandboxedProcessSpec,
} from "./sandboxed-process";
export { resolveDefaultSandboxProfile } from "./script-sandbox/policy";
export {
  FAIL_CLOSED_SANDBOX_PROFILE,
  type SandboxPolicyProvider,
  type ResolvedActiveSandboxPolicy,
  registerSandboxPolicyProvider,
  resetSandboxPolicyProvider,
  resolveActiveSandboxPolicy,
} from "./script-sandbox/provider";
export type {
  EffectiveSandbox,
  SandboxDowngrade,
  SandboxLayer,
  SandboxNote,
} from "./script-sandbox/report";
export { SandboxUnavailableError } from "./script-sandbox/report";
export {
  detectSandboxCapabilities,
  type SandboxCapabilities,
} from "./script-sandbox/capabilities";
export {
  assessSandboxHostReadiness,
  formatSandboxReadinessBanner,
  type SandboxHostReadiness,
} from "./script-sandbox/readiness";
export {
  logSandboxCapabilitiesAtStartup,
  surfaceRunDowngrades,
  type SandboxLogger,
} from "./script-sandbox/observability";
export {
  readGlobalSandboxDefault,
  writeGlobalSandboxDefault,
  globalSandboxDefaultSettings,
  GLOBAL_SANDBOX_DEFAULT_CONFIG_ID,
} from "./script-sandbox/global-default";
