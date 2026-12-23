import { describe, it } from "bun:test";
import { RuleTester } from "eslint";

import { noUnmanagedEntityState } from "./no-unmanaged-entity-state.mjs";

// Drive ESLint's RuleTester through bun:test's describe/it so failures surface
// as normal test cases (RuleTester calls these statics internally).
RuleTester.describe = (text, fn) => describe(text, fn);
RuleTester.it = (text, fn) => it(text, fn);
RuleTester.itOnly = (text, fn) => it(text, fn);

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

// A path inside a backend plugin's src tree (the rule's structural scope).
const BACKEND = "/repo/core/incident-backend/src/hooks.ts";
// A path OUTSIDE any backend plugin (rule must be a no-op here).
const NON_BACKEND = "/repo/core/incident-common/src/hooks.ts";

ruleTester.run("no-unmanaged-entity-state", noUnmanagedEntityState, {
  valid: [
    // (a) A non-entity-shaped hook id is fine.
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "delivered" });`,
    },
    // (a) An entity-shaped hook id OUTSIDE a backend plugin is not flagged
    // (structural scope guard).
    {
      filename: NON_BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "created" });`,
    },
    // (a) An entity-shaped id explicitly allow-listed is suppressed.
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "user.deleted" });`,
      options: [{ allowedHookIds: ["incident.user.deleted"] }],
    },
    // (a) Non-literal id argument cannot be statically classified → ignored.
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: buildId() });`,
    },
  ],

  invalid: [
    // (a) Each entity-change naming-shape suffix inside a backend plugin.
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "created" });`,
      errors: [{ messageId: "changeHook" }],
    },
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "updated" });`,
      errors: [{ messageId: "changeHook" }],
    },
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "system.deleted" });`,
      errors: [{ messageId: "changeHook" }],
    },
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "system.health_changed" });`,
      errors: [{ messageId: "changeHook" }],
    },
    {
      filename: BACKEND,
      code: `const h = defineHook({ plugin: pluginMetadata, id: "resolved" });`,
      errors: [{ messageId: "changeHook" }],
    },
    // (a) Namespaced/member defineHook (e.g. `hooks.defineHook(...)`).
    {
      filename: BACKEND,
      code: `const h = api.defineHook({ plugin: pluginMetadata, id: "updated" });`,
      errors: [{ messageId: "changeHook" }],
    },
  ],
});
