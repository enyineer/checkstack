import type {
  PagingSyncCapabilities,
  PagingSyncProvider,
  ScheduleProvider,
  ScheduleProviderCapabilities,
} from "@checkstack/oncall-backend-api";

/**
 * Why a schedule provider's declared capabilities and its methods disagree, or
 * `null`. A capability is a DECLARED flag the platform and the UI decide from;
 * a provider that declares `alerts` without `createAlert` would fail at the
 * first page, so registration rejects it instead.
 */
export function scheduleProviderShapeIssue({
  provider,
}: {
  provider: Pick<
    ScheduleProvider,
    | "capabilities"
    | "listSchedules"
    | "listShifts"
    | "createAlert"
    | "resolveAlert"
  >;
}): string | null {
  const groups: Array<{
    capability: keyof ScheduleProviderCapabilities;
    methods: Record<string, unknown>;
  }> = [
    {
      capability: "shifts",
      methods: {
        listSchedules: provider.listSchedules,
        listShifts: provider.listShifts,
      },
    },
    {
      capability: "alerts",
      methods: {
        createAlert: provider.createAlert,
        resolveAlert: provider.resolveAlert,
      },
    },
  ];
  for (const { capability, methods } of groups) {
    const names = Object.keys(methods);
    const present = names.filter((name) => typeof methods[name] === "function");
    if (provider.capabilities[capability]) {
      const missing = names.filter((name) => !present.includes(name));
      if (missing.length > 0) {
        return `declares capabilities.${capability} but does not implement ${missing.join(" and ")}`;
      }
    } else if (present.length > 0) {
      return `implements ${present.join(" and ")} but does not declare capabilities.${capability}`;
    }
  }
  return null;
}

/** The same check for a paging-sync provider (`inbound` and `services`). */
export function pagingSyncProviderShapeIssue({
  provider,
}: {
  provider: Pick<
    PagingSyncProvider,
    "capabilities" | "listServices" | "bindInbound"
  >;
}): string | null {
  const checks: Array<{
    capability: keyof PagingSyncCapabilities;
    method: string;
    present: boolean;
  }> = [
    {
      capability: "inbound",
      method: "bindInbound",
      present: typeof provider.bindInbound === "function",
    },
    {
      capability: "services",
      method: "listServices",
      present: typeof provider.listServices === "function",
    },
  ];
  for (const { capability, method, present } of checks) {
    if (provider.capabilities[capability] && !present) {
      return `declares capabilities.${capability} but does not implement ${method}`;
    }
    if (!provider.capabilities[capability] && present) {
      return `implements ${method} but does not declare capabilities.${capability}`;
    }
  }
  return null;
}
