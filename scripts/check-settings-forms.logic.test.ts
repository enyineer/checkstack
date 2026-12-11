import { describe, expect, test } from "bun:test";
import {
  auditFieldAnchors,
  auditSettingsForms,
  findFieldAnchors,
  findRenderedSettings,
  findSettingsDeclarations,
  isFrontendVisibleDeclaration,
} from "./check-settings-forms.logic.ts";

describe("findSettingsDeclarations", () => {
  test("finds exported and module-private declarations", () => {
    const source = [
      `export const retentionSettings = defineSettings({ id: "x", version: 1 });`,
      `const pointer = defineSettings({ id: "y", version: 1 });`,
    ].join("\n");
    expect(findSettingsDeclarations({ source })).toEqual(["retentionSettings", "pointer"]);
  });

  test("ignores an example in a doc comment", () => {
    const source = [
      `/**`,
      ` * export const findabilitySettings = defineSettings({`,
      ` */`,
      `export function defineSettings() {}`,
    ].join("\n");
    expect(findSettingsDeclarations({ source })).toEqual([]);
  });
});

describe("findRenderedSettings", () => {
  test("resolves a SettingsForm's settings prop through the imports", () => {
    const source = [
      `import { SettingsForm } from "@checkstack/ui";`,
      `import { NavigationApi, findabilitySettings } from "@checkstack/navigation-common";`,
      `<SettingsForm`,
      `  settings={findabilitySettings}`,
      `  value={data}`,
      `  onSave={(value) => save.mutateAsync(value)}`,
      `/>`,
    ].join("\n");
    expect(findRenderedSettings({ source })).toEqual([
      "@checkstack/navigation-common#findabilitySettings",
    ]);
  });

  test("follows an import alias and a SchemaForm form expression", () => {
    const source = [
      `import { mcpOAuthSettings as mcp } from "@checkstack/auth-common";`,
      `<SchemaForm form={settingsForm(mcp)} value={v} onChange={set} onSubmit={save} />`,
    ].join("\n");
    expect(findRenderedSettings({ source })).toContain("@checkstack/auth-common#mcpOAuthSettings");
  });

  test("does not count a settings object that is only read, or a commented-out form", () => {
    const source = [
      `import { queueLagThresholds } from "@checkstack/queue-common";`,
      `const value = queueLagThresholds.default;`,
      `// <SettingsForm settings={queueLagThresholds} />`,
    ].join("\n");
    expect(findRenderedSettings({ source })).toEqual([]);
  });
});

describe("findFieldAnchors", () => {
  test("reads literal field anchors only", () => {
    const source = [
      `<SettingsForm id="field-allow-registration" settings={x} />`,
      `<div id={"field-name"} />`,
      "<div id={`field-${key}`} />",
    ].join("\n");
    expect(findFieldAnchors({ source })).toEqual(["allow-registration", "name"]);
  });
});

describe("auditFieldAnchors", () => {
  const formKeys = new Set(["retentionDays", "allowRegistration", "enabled"]);

  test("flags a kebab field id whose SettingsForm field renders in camel case", () => {
    const findings = auditFieldAnchors({
      fields: [{ where: "settings/problems/retention", id: "retention-days" }],
      anchors: new Set(),
      formKeys,
    });
    expect(findings.map((finding) => finding.key)).toEqual([
      "settings/problems/retention#retention-days",
    ]);
  });

  test("accepts the schema key, a rendered kebab anchor and unrelated fields", () => {
    expect(
      auditFieldAnchors({
        fields: [
          { where: "a", id: "retentionDays" },
          { where: "b", id: "allow-registration" },
          { where: "c", id: "enabled" },
          { where: "d", id: "cache-provider" },
        ],
        anchors: new Set(["allow-registration"]),
        formKeys,
      }),
    ).toEqual([]);
  });
});

describe("auditSettingsForms", () => {
  const declarations = [
    { key: "@checkstack/a-common#aSettings", file: "core/a-common/src/a.ts" },
    { key: "@checkstack/b-common#bSettings", file: "plugins/b-common/src/b.ts" },
    { key: "@checkstack/backend#pointer", file: "core/backend/src/p.ts" },
    { key: "@checkstack/c-backend#store", file: "plugins/c-backend/src/store.ts" },
  ];

  test("passes when every *-common declaration is rendered", () => {
    expect(
      auditSettingsForms({
        declarations,
        rendered: new Set(["@checkstack/a-common#aSettings", "@checkstack/b-common#bSettings"]),
      }),
    ).toEqual([]);
  });

  test("reports a *-common declaration that no page renders", () => {
    const findings = auditSettingsForms({
      declarations,
      rendered: new Set(["@checkstack/a-common#aSettings"]),
    });
    expect(findings.map((finding) => finding.key)).toEqual(["@checkstack/b-common#bSettings"]);
  });

  test("backend-only stores are never frontend-visible", () => {
    expect(isFrontendVisibleDeclaration({ file: "core/backend/src/p.ts" })).toBe(false);
    expect(isFrontendVisibleDeclaration({ file: "core/backend-api/src/x.ts" })).toBe(false);
    expect(isFrontendVisibleDeclaration({ file: "plugins/c-backend/src/store.ts" })).toBe(false);
    expect(isFrontendVisibleDeclaration({ file: "core/queue-common/src/lag.ts" })).toBe(true);
  });
});
