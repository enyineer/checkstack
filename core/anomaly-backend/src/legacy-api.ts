import type { LegacyApi, LegacyProcedure } from "@checkstack/backend-api";
import {
  ANOMALY_SENSITIVITY_LEVELS,
  sensitivityFromMultiplier,
  sensitivityMultiplier,
} from "@checkstack/anomaly-common";
import { z } from "zod";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `value` with every `sensitivity` replaced, at any depth. */
function mapSensitivity({
  value,
  map,
}: {
  value: unknown;
  map: (sensitivity: unknown) => unknown;
}): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      key === "sensitivity" ? map(entry) : mapSensitivity({ value: entry, map }),
    ]),
  );
}

const toLevel = (value: unknown): unknown =>
  typeof value === "number" ? sensitivityFromMultiplier(value) : value;
const toMultiplier = (value: unknown): unknown => {
  const level = z.enum(ANOMALY_SENSITIVITY_LEVELS).safeParse(value);
  return level.success ? sensitivityMultiplier(level.data) : value;
};

/** Sensitivity was the band multiplier (2.5); it is a named level now. */
function numericSensitivity({ to }: { to: string }): LegacyProcedure {
  return async ({ input, call }) =>
    mapSensitivity({
      value: await call({ procedure: to, input: mapSensitivity({ value: input, map: toLevel }) }),
      map: toMultiplier,
    });
}

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  getAnomalyConfig: numericSensitivity({ to: "getAnomalyConfig" }),
  getAnomalyAssignmentConfig: numericSensitivity({ to: "getAnomalyAssignmentConfig" }),
  updateAnomalyConfig: numericSensitivity({ to: "updateAnomalyConfig" }),
  updateAnomalyAssignmentConfig: numericSensitivity({ to: "updateAnomalyAssignmentConfig" }),
};
