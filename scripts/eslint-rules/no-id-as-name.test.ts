import { describe, it } from "bun:test";
import { RuleTester } from "eslint";

import { noIdAsName } from "./no-id-as-name.mjs";

RuleTester.describe = (text, fn) => describe(text, fn);
RuleTester.it = (text, fn) => it(text, fn);
RuleTester.itOnly = (text, fn) => it(text, fn);

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: 2022, sourceType: "module" },
});

const error = { messageId: "idAsName" };

ruleTester.run("no-id-as-name", noIdAsName, {
  valid: [
    { code: `const title = configName ?? unknownName({ thing: "check" });` },
    { code: `let systemName;` },
    { code: `const systemName = system?.name;` },
    // Ids where ids belong.
    { code: `const key = scope.id ?? systemId;` },
    { code: `const entityId = bound ?? configId;` },
    { code: `load({ systemId: input.systemId, id: row.id });` },
    // A definition's own technical name.
    { code: `const d = { name: tool.id };` },
    { code: `const p = { packageName: packageOf.get(pluginId) ?? pluginId };` },
    { code: `const p = plugin.packageName ?? pluginId;` },
    // Slugs, DOM attributes and columns that only look like record ids.
    { code: `const t = meta.title ?? pluginId;` },
    { code: `const wanted = spec.name ?? spec.testId;` },
    { code: `const q = { label: schema.checks.strategyId };` },
    // Id translation tables and list items are ids on purpose.
    { code: `const id = aliasTargets.get(typeId) ?? typeId;` },
    { code: `const id = LEGACY_IDS[backendId] ?? backendId;` },
    { code: `const first = id.split(".")[0] ?? id;` },
    // Operators read ids in the log.
    { code: `logger.warn(\`No name for \${names.get(id) ?? id}\`);` },
    { code: `context.logger.info("run", { name: systemId });` },
    { code: `deps.logger.debug(configName || configId);` },
    { code: `const t = "{{ payload.systemName | default('Unknown system') }}";` },
  ],
  invalid: [
    { code: `const title = configName ?? configId;`, errors: [error] },
    { code: `const title = row.name || row.id;`, errors: [error] },
    { code: `const n = names.get(systemId) ?? systemId;`, errors: [error] },
    { code: `const n = input.systemName ? input.systemName : input.systemId;`, errors: [error] },
    { code: `const n = resolveName(systemId) ?? systemId;`, errors: [error] },
    { code: `let systemName = systemId;`, errors: [error] },
    { code: `let name; name = user.id;`, errors: [error] },
    { code: `const { environmentName = environmentId } = input;`, errors: [error] },
    { code: `const run = { systemName: input.systemId };`, errors: [error] },
    { code: `const env = { id: targetId, name: targetId };`, errors: [error] },
    { code: `const n = titles[ruleId] ?? ruleId;`, errors: [error] },
    { code: `const t = "{{ payload.systemName | default(payload.systemId) }}";`, errors: [error] },
    { code: "const t = `on {{ system.name | default(system.id) }}`;", errors: [error] },
  ],
});
