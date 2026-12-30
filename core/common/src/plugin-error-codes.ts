/**
 * The stable codes of every error a plugin author or an administrator can get
 * while a plugin is declared, registered, loaded, installed or upgraded.
 *
 * A code never changes its meaning and is never reused. What it means and how
 * to fix it is documented once, on the boot rules page
 * (`docs/.../developer-guide/reference/boot-rules.md`), under a heading with
 * the code. `scripts/plugin-error-codes.test.ts` fails when a code has no
 * section there, when a section has no code, and when an error on this surface
 * is thrown without one. The texts stay in the docs, not here, because this
 * package is bundled into every frontend plugin.
 *
 * Groups: 1xx loading, 2xx services and extension points, 3xx ids and
 * definitions, 4xx resources and contracts, 5xx settings, jobs and handlers,
 * 6xx frontend, 7xx install, upgrade and uninstall.
 */
const CODES = [
  "CSP101", "CSP102", "CSP103", "CSP104", "CSP105", "CSP106", "CSP107",
  "CSP108", "CSP109", "CSP110", "CSP112", "CSP113", "CSP114",
  "CSP115",
  "CSP201", "CSP202", "CSP203", "CSP204", "CSP205", "CSP206", "CSP207",
  "CSP208", "CSP209", "CSP210", "CSP211", "CSP212", "CSP213", "CSP214",
  "CSP301", "CSP302", "CSP303", "CSP304", "CSP305", "CSP306", "CSP307",
  "CSP308", "CSP309", "CSP310", "CSP311", "CSP312", "CSP313", "CSP314",
  "CSP315", "CSP316", "CSP317",
  "CSP401", "CSP402", "CSP403", "CSP404", "CSP405", "CSP406", "CSP407",
  "CSP408", "CSP409", "CSP410", "CSP411", "CSP412", "CSP413",
  "CSP501", "CSP502", "CSP503", "CSP504", "CSP505", "CSP506", "CSP507",
  "CSP508",
  "CSP601", "CSP602", "CSP603", "CSP604", "CSP605", "CSP606", "CSP607",
  "CSP608", "CSP609", "CSP610", "CSP611",
  "CSP701", "CSP702", "CSP703", "CSP704", "CSP705", "CSP706", "CSP707",
  "CSP708", "CSP709", "CSP710", "CSP711", "CSP712", "CSP713", "CSP714",
  "CSP715", "CSP716", "CSP717", "CSP718", "CSP719", "CSP720",
] as const;

export type PluginErrorCode = (typeof CODES)[number];

/** Every known code. */
export const PLUGIN_ERROR_CODES: readonly PluginErrorCode[] = CODES;
