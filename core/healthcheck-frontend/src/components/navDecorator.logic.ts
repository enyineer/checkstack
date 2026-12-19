import { STATUS_WORD, type StatusKind } from "@checkstack/common";
import {
  healthStatusToKind,
  type SystemHealthStatus,
} from "@checkstack/healthcheck-common";

/** The glyph and its accessible name for a starred / recent system. */
export interface NavDecoratorModel {
  kind: StatusKind;
  label: string;
}

/**
 * The status glyph for one system, picked from the bulk status read the
 * decorators share. `undefined` while the read has not returned or when the
 * system is missing from it (no read access), so nothing is drawn. Pure.
 */
export function navDecoratorModel({
  statuses,
  systemId,
}: {
  statuses: Readonly<Record<string, { status: SystemHealthStatus }>> | undefined;
  systemId: string;
}): NavDecoratorModel | undefined {
  const entry = statuses?.[systemId];
  if (!entry) return undefined;
  const kind = healthStatusToKind({ status: entry.status });
  return { kind, label: STATUS_WORD[kind] };
}
