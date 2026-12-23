import type { Text } from "@checkstack/common";

/**
 * A domain prompt section contributed by the plugin that owns the domain (for
 * example health-check onboarding, or how to build an automation). It is added
 * to the chat / headless system prompt and the MCP `initialize.instructions`
 * only when the principal can use at least one of its `tools`, so an operator
 * without the capability never pays for the prose.
 */
export interface AiGuidanceSection {
  /**
   * Stable id. A local id is qualified with the contributing plugin id; a
   * dotted id must already start with the contributing plugin's id (a plugin
   * cannot contribute into another plugin's namespace).
   */
  id: string;
  /** Short heading rendered above the body. */
  label: Text;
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
  /**
   * Position in the prompt: ascending, ties broken by id. Defaults to
   * `DEFAULT_REGISTRY_ORDER` (1000).
   */
  order?: number;
}
