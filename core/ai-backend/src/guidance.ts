import { createOwnedRegistry } from "@checkstack/backend-api";
import {
  DEFAULT_REGISTRY_ORDER,
  extractAiToolPlaceholders,
  resolveAiToolPlaceholders,
  resolveText,
} from "@checkstack/common";
import type {
  AiGuidanceSection,
  RegisteredAiTool,
} from "@checkstack/ai-backend-api";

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

/** The owner of a section registered without one (the AI platform's own). */
const PLATFORM_OWNER = { pluginId: "ai" } as const;

export interface GuidanceRegistry {
  /**
   * Add a section for `owner` (default: the AI platform). A duplicate id is an
   * authoring error and throws, naming both plugins; a plugin's sections leave
   * on uninstall.
   */
  register(section: AiGuidanceSection, owner?: { pluginId: string }): void;
  /** Every contributed section, sorted by `order` then id (a stable prompt prefix). */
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
  // The extension point qualifies a local id with the contributing plugin and
  // rejects a dotted id from another plugin's namespace
  // (`createGuidanceExtensionPoint`). The platform's own sections
  // (`PLATFORM_GUIDANCE_SECTIONS`) register directly under the `ai` owner.
  const sections = createOwnedRegistry<AiGuidanceSection>({
    name: "ai.guidance",
    idMode: "global", notNamespaced: "the extension point qualifies the id",
  });

  const getSections = (): AiGuidanceSection[] =>
    sections
      .list()
      .toSorted(
        (a, b) =>
          (a.order ?? DEFAULT_REGISTRY_ORDER) -
            (b.order ?? DEFAULT_REGISTRY_ORDER) || a.id.localeCompare(b.id),
      );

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
    register(section, owner = PLATFORM_OWNER) {
      sections.register({ owner, definition: section });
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
          title: resolveText(section.title),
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
