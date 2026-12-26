import { resolveText } from "@checkstack/common";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSlotExtensions } from "@checkstack/frontend-api";
import {
  SystemActionsSlot,
  SystemTabSectionsSlot,
  SystemTabsSlot,
  type System,
  type SystemActionState,
  type SystemSituation,
  type SystemTabState,
  type SystemTabStateInput,
} from "@checkstack/catalog-common";
import { ActionProbe, HubStateProbe } from "./HubProbes";
import {
  buildHubTabBar,
  tabEmptiness,
  type TabEmptiness,
  type HubSectionReport,
  type HubTabBarItem,
  type HubTabDescriptor,
} from "./systemHubTabs.logic";
import type { ReportedAction } from "./systemActions.logic";

/** Tabs that never report are shown anyway after this long. */
const TAB_SETTLE_GRACE_MS = 3000;

const sameTabState = (a: SystemTabState | undefined, b: SystemTabState) =>
  a !== undefined &&
  a.visible === b.visible &&
  a.count === b.count &&
  a.problemCount === b.problemCount &&
  a.loading === b.loading &&
  a.denied === b.denied &&
  a.partial === b.partial;

/** Keyed probe reports that only re-render the page when a value changed. */
function useTabReports() {
  const [reports, setReports] = useState<Record<string, SystemTabState>>({});
  const report = useCallback((key: string, state: SystemTabState) => {
    setReports((prev) =>
      sameTabState(prev[key], state) ? prev : { ...prev, [key]: state },
    );
  }, []);
  return { reports, report };
}

/**
 * Everything the hub needs from the tab slots: the probes to mount, the tab
 * bar, whether it settled, and the extensions for rendering tab bodies.
 */
export function useSystemHubTabs({
  input,
  systemKey,
  requested,
}: {
  input: SystemTabStateInput;
  /** The tab the URL asks for: shown even when it has nothing in it. */
  requested?: string;
  /** Reset the reports when the system changes. */
  systemKey: string;
}) {
  const tabExtensions = useSlotExtensions(SystemTabsSlot);
  const sectionExtensions = useSlotExtensions(SystemTabSectionsSlot);
  const { reports, report } = useTabReports();
  // Report keys carry the system, so another system's reports never leak in.
  const keyOf = useCallback(
    (kind: "tab" | "section", id: string) => `${systemKey}|${kind}:${id}`,
    [systemKey],
  );

  const [graceElapsed, setGraceElapsed] = useState(false);
  useEffect(() => {
    setGraceElapsed(false);
    const timer = setTimeout(() => setGraceElapsed(true), TAB_SETTLE_GRACE_MS);
    return () => clearTimeout(timer);
  }, [systemKey]);

  const probes = useMemo(
    () => (
      <>
        {tabExtensions.map((extension) => {
          const metadata = extension.metadata;
          if (!metadata || metadata.kind === "container") return null;
          return (
            <HubStateProbe
              key={`${systemKey}:tab:${extension.id}`}
              reportKey={keyOf("tab", metadata.id)}
              readGate={metadata.gate}
              useState={metadata.useTabState}
              input={input}
              onReport={report}
            />
          );
        })}
        {sectionExtensions.map((extension) =>
          extension.metadata ? (
            <HubStateProbe
              key={`${systemKey}:section:${extension.id}`}
              reportKey={keyOf("section", extension.id)}
              readGate={extension.metadata.gate}
              useState={extension.metadata.useSectionState}
              input={input}
              onReport={report}
            />
          ) : null,
        )}
      </>
    ),
    [tabExtensions, sectionExtensions, input, report, systemKey, keyOf],
  );

  const descriptors = useMemo(
    (): HubTabDescriptor[] =>
      tabExtensions.flatMap((extension) =>
        extension.metadata
          ? [
              {
                id: extension.metadata.id,
                label: resolveText(extension.metadata.label),
                order: extension.metadata.order ?? 0,
                pinned: extension.metadata.pinned,
                configurable: extension.metadata.configurable,
                kind: extension.metadata.kind ?? "owned",
              },
            ]
          : [],
      ),
    [tabExtensions],
  );

  const sectionReports = useMemo(
    (): HubSectionReport[] =>
      sectionExtensions.flatMap((extension) =>
        extension.metadata
          ? [
              {
                tabId: extension.metadata.tabId,
                state: reports[keyOf("section", extension.id)],
              },
            ]
          : [],
      ),
    [sectionExtensions, reports, keyOf],
  );

  const ownStates = useMemo(() => {
    const states: Record<string, SystemTabState | undefined> = {};
    for (const descriptor of descriptors) {
      states[descriptor.id] = reports[keyOf("tab", descriptor.id)];
    }
    return states;
  }, [descriptors, reports, keyOf]);

  const bar = useMemo(() => {
    const built = buildHubTabBar({
      tabs: descriptors,
      ownStates,
      sections: sectionReports,
      canManageSystem: input.canManageSystem,
      requested,
    });
    if (built.settled || !graceElapsed) return built;
    // After the grace period, show what reported so far and stop waiting.
    const settledStates: Record<string, SystemTabState | undefined> = {};
    for (const [id, state] of Object.entries(ownStates)) {
      settledStates[id] = state ?? { visible: false, loading: false };
    }
    return {
      ...buildHubTabBar({
        tabs: descriptors,
        ownStates: settledStates,
        sections: sectionReports.map((section) => ({
          ...section,
          state: section.state ?? { visible: false, loading: false },
        })),
        canManageSystem: input.canManageSystem,
        requested,
      }),
      settled: true,
    };
  }, [descriptors, ownStates, sectionReports, input.canManageSystem, requested, graceElapsed]);

  /** Whether a section reported content (its body is rendered only then). */
  const isSectionVisible = useCallback(
    (extensionId: string) =>
      reports[keyOf("section", extensionId)]?.visible ?? false,
    [reports, keyOf],
  );

  /** What the open tab says when it has no content; undefined = its body. */
  const emptinessOf = useCallback(
    (tabId: string): TabEmptiness | undefined => {
      const tab = descriptors.find((candidate) => candidate.id === tabId);
      if (!tab) return undefined;
      return tabEmptiness({
        tab,
        ownState: ownStates[tabId],
        sections: sectionReports,
      });
    },
    [descriptors, ownStates, sectionReports],
  );

  return {
    probes,
    items: bar.items as HubTabBarItem[],
    settled: bar.settled,
    tabExtensions,
    sectionExtensions,
    isSectionVisible,
    emptinessOf,
  };
}

const sameActionState = (
  a: SystemActionState | undefined,
  b: SystemActionState,
) =>
  a !== undefined &&
  a.visible === b.visible &&
  a.label === b.label &&
  a.href === b.href &&
  a.disabledReason === b.disabledReason;

/**
 * The header overflow menu and banner primary candidates from
 * `SystemActionsSlot`: probes to mount, the reported actions, and `select`,
 * which runs the LATEST `onSelect` of an action.
 */
export function useSystemHubActions({
  system,
  situation,
}: {
  system: System;
  situation: SystemSituation | undefined;
}) {
  const extensions = useSlotExtensions(SystemActionsSlot);
  const [states, setStates] = useState<Record<string, SystemActionState>>({});
  const latest = useRef<Record<string, SystemActionState>>({});

  const report = useCallback((key: string, state: SystemActionState) => {
    latest.current[key] = state;
    setStates((prev) =>
      sameActionState(prev[key], state) ? prev : { ...prev, [key]: state },
    );
  }, []);

  const probes = useMemo(
    () => (
      <>
        {extensions.map((extension) =>
          extension.metadata ? (
            <ActionProbe
              key={`${system.id}:${extension.id}`}
              reportKey={extension.id}
              useAction={extension.metadata.useAction}
              system={system}
              situation={situation}
              onReport={report}
            />
          ) : null,
        )}
      </>
    ),
    [extensions, system, situation, report],
  );

  const actions = useMemo(
    (): ReportedAction[] =>
      extensions.flatMap((extension) =>
        extension.metadata
          ? [
              {
                id: extension.id,
                placement: extension.metadata.placement,
                order: extension.metadata.order ?? 0,
                precedence: extension.metadata.precedence ?? 0,
                group: extension.metadata.group,
                state: states[extension.id],
              },
            ]
          : [],
      ),
    [extensions, states],
  );

  const select = useCallback((id: string) => {
    latest.current[id]?.onSelect?.();
  }, []);

  return { probes, actions, select };
}
