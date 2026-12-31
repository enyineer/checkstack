import type { AiGuidanceSection } from "@checkstack/ai-backend-api";

/**
 * How to answer "how do I extend Checkstack": read the generated extension
 * catalog instead of guessing, because the set of slots and extension points
 * changes with the code. The catalog is a docs page, so it is reached with the
 * docs tools.
 */
export const EXTENDING_CHECKSTACK_INSTRUCTION =
  "When asked how to extend or customize Checkstack (add a UI element to a " +
  "page, register a new check type, notification channel, secret backend, " +
  "automation action, status widget, AI tool or any other plugin " +
  "contribution), read the extension catalog before answering. It lists " +
  "every frontend slot and backend extension point on this build with its id, " +
  "owning package, context type or interface and a usage example. " +
  "1) Call {{tool:ai.getDoc}} with slug " +
  '"developer-guide/reference/extension-catalog" for the overview table of ' +
  "all ids, and find the entry that matches the goal; a frontend slot is " +
  "filled with a React component, a backend extension point is filled in a " +
  "plugin's register(env). " +
  "2) The index links to one page per plugin (slug " +
  '"developer-guide/reference/extension-catalog/<plugin>"); read it with ' +
  "{{tool:ai.getDoc}} for the full context type, interface and example. " +
  "{{tool:ai.searchDocs}} also finds catalog entries by id or keyword. " +
  "3) Answer with the exact id, package, import and a usage example from " +
  "the catalog. Never invent a slot or extension point id; if none fits, say " +
  "so and name the closest ones. The catalog is generated from the source " +
  "(bun run generate:extension-catalog), so it is the authority over older " +
  "prose pages.";

/** The tools whose availability makes the extending guide relevant. */
export const EXTENDING_CHECKSTACK_TOOLS = ["ai.getDoc", "ai.searchDocs"];

/** The platform guidance section about extending Checkstack. */
export const EXTENDING_GUIDANCE: AiGuidanceSection = {
  id: "ai.extending-checkstack",
  label: "Extending Checkstack",
  body: EXTENDING_CHECKSTACK_INSTRUCTION,
  tools: EXTENDING_CHECKSTACK_TOOLS,
};
