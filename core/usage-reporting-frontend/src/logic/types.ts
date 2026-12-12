import type { RecordClientErrorsInput } from "@checkstack/usage-reporting-common";

/** One client error fingerprint with its count (the `recordClientErrors` shape). */
export type ClientErrorEntry = RecordClientErrorsInput["errors"][number];
