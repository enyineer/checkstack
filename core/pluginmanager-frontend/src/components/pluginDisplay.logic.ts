import {
  packageKindLabel,
  pluginOriginLabel,
  type InstallChange,
  type InstalledPlugin,
  type InstallPreview,
  type PluginInstanceState,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";
import { countLabel } from "@checkstack/common";
import type { ConfirmActionName } from "@checkstack/ui";

type Feature = PluginFeature<InstalledPlugin>;

/** A feature the admin installed at runtime (any of its packages can be removed). */
export function isInstalledByYou(feature: Feature): boolean {
  return feature.packages.some((p) => p.isUninstallable);
}

/** "Built in" or "Installed by you": a kind, not a health state. */
export function originOf(feature: Feature): "Built in" | "Installed by you" {
  return pluginOriginLabel({ installedByYou: isInstalledByYou(feature) });
}

/**
 * The package whose removal uninstalls the feature (the primary package of a
 * runtime-installed bundle). A built-in feature has none: it ships with the
 * release.
 */
export function removablePackage(feature: Feature): InstalledPlugin | undefined {
  const removable = feature.packages.filter((p) => p.isUninstallable);
  return removable.find((p) => p.isPrimary) ?? removable[0];
}

/** Whether any row offers an action, so an all-empty Actions column is not drawn. */
export function anyAction(features: readonly Feature[]): boolean {
  return features.some((f) => removablePackage(f) !== undefined);
}

/** One line per package for the details disclosure: "Server package, v1.2.0". */
export function packageDetailLines(
  feature: Feature,
): Array<{ name: string; kind: string; version: string }> {
  return feature.packages.map((p) => ({
    name: p.name,
    kind: packageKindLabel({ type: p.type }),
    version: p.version,
  }));
}

/** The rule a message names at its end, if any: "... [CSP109]". */
export function codeIn(message: string): string | undefined {
  return /\[(CSP\d{3})\]/.exec(message)?.[1];
}

/** One thing about an installed plugin an administrator should know. */
export interface PluginProblem {
  tone: "danger" | "warning";
  /** What is the case, in one line: "Not running", "Running 1.0.0, not 1.1.0". */
  headline: string;
  /** The reason, as the platform reported it. */
  message: string;
  code: string | undefined;
}

/**
 * What is wrong with a runtime-installed feature, over all its packages and the
 * running instances. Instances that report the same thing are named once.
 */
export function pluginProblems(feature: Feature): PluginProblem[] {
  const problems = new Map<string, PluginProblem & { hosts: Set<string> }>();
  const hosts = new Set<string>();
  const add = ({
    state,
    problem,
  }: {
    state: PluginInstanceState;
    problem: PluginProblem;
  }) => {
    const key = `${problem.headline}\n${problem.message}`;
    const known = problems.get(key) ?? { ...problem, hosts: new Set<string>() };
    known.hosts.add(state.instanceId);
    problems.set(key, known);
  };
  for (const { instances } of feature.packages) {
    for (const state of instances) {
      hosts.add(state.instanceId);
      if (state.status === "failed") {
        add({
          state,
          problem: {
            tone: "danger",
            headline: state.runningVersion
              ? `Still running ${state.runningVersion}: ${state.version} did not start`
              : "Not running",
            message: state.error ?? "The instance gave no reason.",
            code: state.code ?? undefined,
          },
        });
      }
      for (const message of state.warnings) {
        add({
          state,
          problem: {
            tone: "warning",
            headline: "Runs with a warning",
            message,
            code: codeIn(message),
          },
        });
      }
    }
  }
  return [...problems.values()].map(({ hosts: affected, headline, ...rest }) => ({
    ...rest,
    headline:
      hosts.size > 1 && affected.size < hosts.size
        ? `${headline} (${affected.size} of ${countLabel({ count: hosts.size, singular: "instance" })})`
        : headline,
  }));
}

/** What installing does to what is there, for the confirmation. */
export function installEffect({ preview }: { preview: InstallPreview }): string {
  const { version } = preview.primary;
  switch (preview.change) {
    case "upgrade":
    case "downgrade": {
      return `Version ${version} replaces ${preview.installedVersion}.`;
    }
    case "reinstall": {
      return `Version ${version} is installed again.`;
    }
    case "install": {
      return `Version ${version} is installed.`;
    }
  }
}

/** The question an install asks, by what it does to the plugin. */
export const INSTALL_ACTION = {
  install: "install",
  upgrade: "upgrade",
  downgrade: "downgrade",
  reinstall: "reinstall",
} as const satisfies Record<InstallChange, ConfirmActionName>;

const DONE: Record<InstallChange, string> = {
  install: "Installed",
  upgrade: "Upgraded to",
  downgrade: "Downgraded to",
  reinstall: "Reinstalled",
};

/** What really happened, on every instance. */
export function installOutcome({
  change,
  version,
  instances,
  pendingInstances,
}: {
  change: InstallChange;
  version: string;
  instances: readonly PluginInstanceState[];
  pendingInstances: number;
}): { complete: boolean; text: string } {
  const failed = instances.filter((state) => state.status === "failed").length;
  const total = instances.length + pendingInstances;
  const parts = [
    ...(failed > 0 ? [`${failed} of ${countLabel({ count: total, singular: "instance" })} could not start it`] : []),
    ...(pendingInstances > 0
      ? [`${pendingInstances} of ${countLabel({ count: total, singular: "instance" })} did not report yet`]
      : []),
  ];
  const done = `${DONE[change]} ${version}`;
  return parts.length === 0
    ? { complete: true, text: `${done}.` }
    : { complete: false, text: `${done}, but ${parts.join(" and ")}. See the plugin list.` };
}
