/**
 * Decides what a YAML example of the docs is, and turns it into the whole
 * document the real validator accepts.
 */
import { parseAllDocuments } from "yaml";
import { isRecord } from "./automation-registrations.logic";
import {
  CHECKSTACK_API_VERSION,
  CHECKSTACK_NAMESPACE,
  namespaceOf,
} from "../core/gitops-common/src";

export type YamlExample =
  /** A whole or partial automation definition. */
  | { kind: "automation"; definition: Record<string, unknown> }
  /** One or more GitOps manifests. */
  | { kind: "manifest"; yaml: string }
  /** The `strategy` and `config` of a health check, without the manifest around it. */
  | { kind: "check"; strategy: string; config: unknown; collectors: unknown }
  /** A list of collector assertions. */
  | { kind: "assertions"; rules: unknown[] }
  /** YAML of another tool (Kubernetes, Compose, CI, Backstage). */
  | { kind: "foreign" }
  /** Marked ` ```yaml partial `: cannot stand on its own. */
  | { kind: "partial" }
  | { kind: "invalid"; problem: string };

const AUTOMATION_KEYS = ["triggers", "actions", "conditions", "trigger", "uses_state"];

/** Top-level keys that name the tool a file belongs to. */
const FOREIGN_KEYS = [
  "services", // Docker Compose
  "include",
  "exporters", // OpenTelemetry Collector
  "containers", // Kubernetes fragments
  "initContainers",
  "backend", // Backstage app-config
  "app",
  "auth",
  "checkstack",
  "notifications",
  "on", // GitHub Actions
  "run",
  "uses",
];

/** Keys of a step of an automation or of a branch of one. */
const STEP_KEYS = [
  "action",
  "choose",
  "parallel",
  "sequence",
  "delay",
  "repeat",
  "variables",
  "condition",
  "stop",
  "wait_for_trigger",
  "wait_until",
  "find_artifact",
  "close_artifact",
];

const has = (value: Record<string, unknown>, keys: readonly string[]) =>
  keys.some((key) => key in value);

/** Classify the code of one ` ```yaml ` block. */
export function classifyYaml({ code, meta }: { code: string; meta: string }): YamlExample {
  const documents = parseAllDocuments(code);
  const error = documents.flatMap((document) => document.errors)[0];
  if (error) return { kind: "invalid", problem: error.message.split("\n")[0] ?? "" };
  if (meta.split(/\s+/).includes("partial")) return { kind: "partial" };

  const values: unknown[] = documents.map((document) => document.toJS());
  const [first] = values;
  // Only comments, such as the schema line of an editor.
  if (first === null || first === undefined) return { kind: "partial" };

  if (Array.isArray(first)) {
    if (first.every((item) => isRecord(item) && "field" in item && "operator" in item)) {
      return { kind: "assertions", rules: first };
    }
    if (first.every((item) => isRecord(item) && has(item, FOREIGN_KEYS))) return { kind: "foreign" };
    // A Backstage scaffolder step also has `action`, and names it `input`.
    if (first.every((item) => isRecord(item) && "action" in item && "input" in item)) {
      return { kind: "foreign" };
    }
    if (first.every((item) => isRecord(item) && has(item, STEP_KEYS))) {
      return { kind: "automation", definition: { actions: first } };
    }
    return { kind: "invalid", problem: "unknown list; mark a fragment with ```yaml partial" };
  }
  if (!isRecord(first)) return { kind: "invalid", problem: "not a mapping or a list" };

  if (typeof first.apiVersion === "string") {
    return namespaceOf(first.apiVersion) === CHECKSTACK_NAMESPACE
      ? { kind: "manifest", yaml: code }
      : { kind: "foreign" };
  }
  if ("kind" in first && "metadata" in first) {
    return { kind: "manifest", yaml: `apiVersion: ${CHECKSTACK_API_VERSION}\n${code}` };
  }
  if (typeof first.strategy === "string") {
    return {
      kind: "check",
      strategy: first.strategy,
      config: first.config,
      collectors: first.collectors,
    };
  }
  // Before the automation keys: a GitHub workflow has `on`, a Compose file `services`.
  if (has(first, FOREIGN_KEYS)) return { kind: "foreign" };
  if (has(first, AUTOMATION_KEYS)) return { kind: "automation", definition: first };
  const { spec } = first;
  if (isRecord(spec) && has(spec, FOREIGN_KEYS)) return { kind: "foreign" };
  // `spec.healthchecks`, `spec.groups`: the extensions of a System.
  if (isRecord(spec) && !("config" in spec)) {
    return {
      kind: "manifest",
      yaml: `apiVersion: ${CHECKSTACK_API_VERSION}\nkind: System\nmetadata:\n  name: example\n${code}`,
    };
  }
  return { kind: "invalid", problem: "unknown YAML; mark a fragment with ```yaml partial" };
}
