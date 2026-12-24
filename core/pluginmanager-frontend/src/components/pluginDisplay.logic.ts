import {
  packageKindLabel,
  versionText,
  type CompatibilityIssue,
  type InstallChange,
  type InstalledPlugin,
  type InstallEvent,
  type InstallPreview,
  type PluginInstanceState,
  type PluginFeature,
} from "@checkstack/pluginmanager-common";
import { countLabel } from "@checkstack/common";
import type { ConfirmActionName } from "@checkstack/ui";

type Feature = PluginFeature<InstalledPlugin>;

/**
 * The package whose removal uninstalls the plugin (the primary package of an
 * installed bundle). A built-in plugin has none: it ships with the release.
 */
export function removablePackage(feature: Feature): InstalledPlugin | undefined {
  const removable = feature.packages.filter((p) => p.isUninstallable);
  return removable.find((p) => p.isPrimary) ?? removable[0];
}

/** One line per package for the details disclosure: "Server part: @acme/x, v1.2.0". */
export function packageDetailLines(feature: Feature): Array<{ name: string; text: string }> {
  return feature.packages.map(({ name, type, version }) => ({
    name,
    text: [`${packageKindLabel({ type })} part: ${name}`, versionText({ version })]
      .filter((part) => part !== undefined)
      .join(", "),
  }));
}

/** The rule a message names at its end, if any: "... [CSP109]". */
export function codeIn(message: string): string | undefined {
  return /\[(CSP\d{3})\]/.exec(message)?.[1];
}

/** Something about a plugin an administrator should know, in words. */
export interface PluginProblem {
  tone: "danger" | "warning";
  /** What is the case, in one line: "Not running", "Still running 1.0.0". */
  headline: string;
  /** Why, in a sentence of its own. */
  reason: string;
  /** What the server reported, word for word. It goes behind "Details". */
  report: string | undefined;
  code: string | undefined;
}

const START_FAILURES: Readonly<Record<string, string>> = {
  CSP102: "Its program could not be loaded.",
  CSP106: "Another plugin already uses its internal name.",
  CSP107: "This version changed the plugin's internal name, so it would start without its data.",
  CSP108: "Its change to the database failed. Nothing of that change was kept.",
  CSP112: "It needs another plugin that is not installed.",
  CSP113: "It and another plugin wait for each other.",
  CSP214: "It needs another plugin that is not installed.",
  CSP706: "Its files were changed after it was installed. Install it again.",
  CSP707: "It is not made for this version of Checkstack.",
  CSP708: "It is made for a newer version of Checkstack.",
  CSP709: "It is not made for this version of Checkstack.",
  CSP710: "It needs a part that this version of Checkstack does not have.",
  CSP713: "Its files are missing. Install it again.",
  CSP718: "A plugin that is now part of Checkstack uses its internal name.",
  CSP719: "The packages it needs could not be installed.",
};

/** Why a plugin did not start, in words, from the rule behind the failure. */
export function startFailureReason({ code }: { code: string | undefined }): string {
  return (
    (code === undefined ? undefined : START_FAILURES[code]) ??
    "It reported an error when it started."
  );
}

/**
 * What is wrong with an installed plugin, over all its packages and the running
 * servers. Servers that report the same thing are named once.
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
    const key = `${problem.headline}\n${problem.report}`;
    const known = problems.get(key) ?? { ...problem, hosts: new Set<string>() };
    known.hosts.add(state.instanceId);
    problems.set(key, known);
  };
  for (const { instances } of feature.packages) {
    for (const state of instances) {
      hosts.add(state.instanceId);
      if (state.status === "failed") {
        const code = state.code ?? undefined;
        add({
          state,
          problem: {
            tone: "danger",
            headline: state.runningVersion
              ? `Version ${state.version} did not start, ${state.runningVersion} is still running`
              : "Not running",
            reason: startFailureReason({ code }),
            report: state.error ?? undefined,
            code,
          },
        });
      }
      for (const message of state.warnings) {
        add({
          state,
          problem: {
            tone: "warning",
            headline: "Running, with a warning",
            reason: "Some of its functions may not work.",
            report: message,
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
        ? `${headline} (${affected.size} of ${countLabel({ count: hosts.size, singular: "server" })})`
        : headline,
  }));
}

/** The one-word status of an installed plugin, for its row. */
export function pluginStatus(feature: Feature): {
  status: "up" | "degraded" | "down" | "neutral";
  word: string;
} {
  const states = feature.packages.flatMap(({ instances }) => instances);
  const failed = states.filter(({ status }) => status === "failed");
  if (failed.some(({ runningVersion }) => runningVersion === null)) {
    return failed.length === states.length
      ? { status: "down", word: "Not running" }
      : { status: "degraded", word: "Partly running" };
  }
  if (failed.length > 0) return { status: "degraded", word: "Old version running" };
  if (states.some(({ warnings }) => warnings.length > 0)) {
    return { status: "degraded", word: "Warning" };
  }
  return states.length === 0
    ? { status: "neutral", word: "Not reported yet" }
    : { status: "up", word: "Running" };
}

/** What installing does to what is there, for the confirmation. */
export function installEffect({ preview }: { preview: InstallPreview }): string {
  const { version } = preview.primary;
  switch (preview.change) {
    case "upgrade":
    case "downgrade": {
      return `Version ${version} replaces ${preview.installedVersion}. No restart is needed, and its data is kept.`;
    }
    case "reinstall": {
      return `Version ${version} is installed again. No restart is needed, and its data is kept.`;
    }
    case "install": {
      return `Version ${version} is installed and starts right away. No restart is needed.`;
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

const DONE: Record<InstallChange, (props: { title: string; version: string }) => string> = {
  install: ({ title, version }) => `${title} ${version} installed`,
  upgrade: ({ title, version }) => `${title} upgraded to ${version}`,
  downgrade: ({ title, version }) => `${title} downgraded to ${version}`,
  reinstall: ({ title, version }) => `${title} ${version} installed again`,
};

/** What really happened, on every server. */
export function installOutcome({
  title,
  change,
  version,
  instances,
  pendingInstances,
}: {
  title: string;
  change: InstallChange;
  version: string;
  instances: readonly PluginInstanceState[];
  pendingInstances: number;
}): { complete: boolean; text: string } {
  const failed = instances.filter((state) => state.status === "failed").length;
  const total = countLabel({
    count: instances.length + pendingInstances,
    singular: "server",
  });
  const parts = [
    ...(failed > 0 ? [`it did not start on ${failed} of ${total}`] : []),
    ...(pendingInstances > 0 ? [`${pendingInstances} of ${total} did not answer yet`] : []),
  ];
  const done = DONE[change]({ title, version });
  return parts.length === 0
    ? { complete: true, text: `${done}.` }
    : { complete: false, text: `${done}, but ${parts.join(" and ")}. See the list of plugins.` };
}

/** Where the plugin runs, for the confirmation. */
export function whatItBrings({ preview }: { preview: Pick<InstallPreview, "packages"> }): string {
  const types = new Set(preview.packages.map(({ checkstack }) => checkstack.type));
  const parts = [
    ...(types.has("backend") || types.has("plugin") ? ["a part that runs on your servers"] : []),
    ...(types.has("frontend") || types.has("plugin") ? ["a part that runs in the browser"] : []),
  ];
  const text = nameList({ names: parts });
  return text === "" ? "Code for other plugins" : `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
}

/** An install that failed: what is running now, with the server's report behind "Details". */
export function installFailure({
  title,
  preview,
  message,
}: {
  title: string;
  preview: Pick<InstallPreview, "change" | "installedVersion">;
  message: string;
}): PluginProblem {
  return {
    tone: "danger",
    headline: `${title} could not be installed`,
    reason:
      preview.change === "install"
        ? "Nothing was changed. The details say what went wrong."
        : `The details say what went wrong. See the list of plugins for whether ${preview.installedVersion} is still running.`,
    report: message,
    code: codeIn(message),
  };
}

/** "A", "A and B", "A, B and C". */
export function nameList({ names }: { names: readonly string[] }): string {
  const last = names.at(-1) ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The names of `packages`, each plugin once. */
export function titlesFor({
  packages,
  titles,
}: {
  packages: readonly string[];
  titles: Readonly<Record<string, string>>;
}): string[] {
  return [...new Set(packages.map((name) => titles[name] ?? "Unknown plugin"))];
}

/** A version that leads the declared range: "^1.0.0" reads as "1.0.0 or newer". */
function readableRange({ range }: { range: string }): string | undefined {
  const version = /^[\^~]?(\d+\.\d+\.\d+(?:-[\w.]+)?)$/.exec(range.trim());
  if (!version) return undefined;
  if (range.trim().startsWith("^")) return `${version[1]} or a later ${version[1]?.split(".")[0]}.x version`;
  return version[1];
}

/** Why an install would fail, in words. The package's own message goes behind "Details". */
export function compatibilityReason({
  issue,
  titles,
}: {
  issue: CompatibilityIssue;
  titles: Readonly<Record<string, string>>;
}): string {
  switch (issue.kind) {
    case "platform-version-mismatch": {
      if (issue.code === "CSP708") {
        return "It is made for a newer version of Checkstack. Update Checkstack, or install an older version of the plugin.";
      }
      const wanted = readableRange({ range: issue.declared });
      return wanted === undefined
        ? `It does not say that it works with Checkstack ${issue.actual}. Ask its author for a version that does.`
        : `It needs Checkstack ${wanted}, and this is ${issue.actual}.`;
    }
    case "version-mismatch": {
      return "It is made for another version of Checkstack. Install a version of the plugin that is made for this one.";
    }
    case "missing-dependency": {
      return `It needs ${titles[issue.dependency] ?? "another plugin"}, which is not here.`;
    }
    case "remote-name-collision":
    case "plugin-id-taken": {
      const [owner] = issue.actual?.split(", ") ?? [];
      return owner === undefined
        ? "Its internal name belongs to a plugin that is part of Checkstack. Ask its author for a version with a name of its own."
        : `Its internal name is already used by ${titles[owner] ?? "another plugin"}. If it is meant to replace that plugin, uninstall ${titles[owner] ?? "that one"} first and keep its data.`;
    }
  }
}

const EVENT_STEPS: Record<InstallEvent["phase"], string> = {
  validate: "check the package",
  persist: "store the package",
  "in-process-load": "start the plugin",
  "in-process-unload": "stop the plugin",
  broadcast: "tell all servers",
  "destructive-cleanup": "remove the plugin and what you chose to delete",
  audit: "write the log",
};

/** "Install: start the plugin". */
export function eventStepText({
  action,
  phase,
}: Pick<InstallEvent, "action" | "phase">): string {
  return `${action === "install" ? "Install" : "Uninstall"}: ${EVENT_STEPS[phase]}`;
}

export const EVENT_STATUS_WORD: Record<InstallEvent["status"], string> = {
  started: "Started",
  succeeded: "Done",
  failed: "Failed",
};
