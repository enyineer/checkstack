import {
  extractAiToolPlaceholders,
  resolveAiToolPlaceholders,
} from "@checkstack/common";
import type { RegisteredAiTool } from "./tool-registry";

/**
 * A domain prompt section contributed by the plugin that owns the domain (for
 * example health-check onboarding, or how to build an automation). It is added
 * to the chat / headless system prompt and the MCP `initialize.instructions`
 * only when the principal can use at least one of its `tools`, so an operator
 * without the capability never pays for the prose.
 */
export interface AiGuidanceSection {
  /** Stable id; qualified with the contributing plugin id by the extension point. */
  id: string;
  /** Short heading rendered above the body. */
  title: string;
  /**
   * The prose. Refer to tools with `{{tool:<plugin>.<name>}}` placeholders; they
   * resolve to the provider-safe name the model actually sees.
   */
  body: string;
  /**
   * Tool names (dotted or provider-safe). The section is included when the
   * principal has at least one of them available.
   */
  tools: string[];
}

/** A section ready to render: placeholders resolved. */
export interface ResolvedGuidanceSection {
  id: string;
  title: string;
  body: string;
}

/** One thing wrong with a contributed section. */
export interface GuidanceProblem {
  sectionId: string;
  kind: "unknown-tool" | "unresolved-placeholder";
  /** The tool name or placeholder reference that did not resolve. */
  reference: string;
}

export interface GuidanceRegistry {
  /** Add a section. A duplicate id is an authoring error and throws. */
  contribute(section: AiGuidanceSection): void;
  /** Every contributed section, sorted by id (a stable prompt prefix). */
  getSections(): AiGuidanceSection[];
  /**
   * The sections relevant to a principal: those with at least one of their
   * `tools` among `principalTools`, bodies with placeholders resolved.
   */
  buildGuidanceSections(args: {
    principalTools: ReadonlyArray<Pick<RegisteredAiTool, "name">>;
  }): ResolvedGuidanceSection[];
  /** Check every section against the live tool registry. Never throws. */
  validate(): GuidanceProblem[];
  /** Like {@link GuidanceRegistry.validate} but throws when anything is wrong. */
  assertValid(): void;
}

/**
 * The guidance store. `resolveName` maps any spelling of a tool name to the
 * provider-safe registry name (or `undefined` when no such tool is registered),
 * so sections can be written against the dotted `<plugin>.<tool>` names.
 */
export function createGuidanceRegistry({
  resolveName,
}: {
  resolveName: (name: string) => string | undefined;
}): GuidanceRegistry {
  const sections = new Map<string, AiGuidanceSection>();

  const getSections = (): AiGuidanceSection[] =>
    [...sections.values()].toSorted((a, b) => a.id.localeCompare(b.id));

  const validate = (): GuidanceProblem[] => {
    const problems: GuidanceProblem[] = [];
    for (const section of getSections()) {
      for (const tool of section.tools) {
        if (resolveName(tool) === undefined) {
          problems.push({
            sectionId: section.id,
            kind: "unknown-tool",
            reference: tool,
          });
        }
      }
      for (const reference of extractAiToolPlaceholders({
        text: section.body,
      })) {
        if (resolveName(reference) === undefined) {
          problems.push({
            sectionId: section.id,
            kind: "unresolved-placeholder",
            reference,
          });
        }
      }
    }
    return problems;
  };

  return {
    contribute(section) {
      if (sections.has(section.id)) {
        throw new Error(
          `AI guidance section "${section.id}" is already contributed.`,
        );
      }
      sections.set(section.id, section);
    },

    getSections,

    buildGuidanceSections({ principalTools }) {
      const available = new Set(principalTools.map((tool) => tool.name));
      const out: ResolvedGuidanceSection[] = [];
      for (const section of getSections()) {
        const relevant = section.tools.some((tool) => {
          const name = resolveName(tool);
          return name !== undefined && available.has(name);
        });
        if (!relevant) continue;
        out.push({
          id: section.id,
          title: section.title,
          body: resolveAiToolPlaceholders({
            text: section.body,
            resolve: resolveName,
          }).text,
        });
      }
      return out;
    },

    validate,

    assertValid() {
      const problems = validate();
      if (problems.length === 0) return;
      throw new Error(
        `Invalid AI guidance: ${problems
          .map((p) => `${p.sectionId}: ${p.kind} "${p.reference}"`)
          .join("; ")}`,
      );
    },
  };
}

/** Render resolved sections as one prompt block (empty string when none). */
export function renderGuidanceSections({
  sections,
}: {
  sections: readonly ResolvedGuidanceSection[];
}): string {
  return sections
    .map((section) => `## ${section.title}\n${section.body}`)
    .join("\n\n");
}
