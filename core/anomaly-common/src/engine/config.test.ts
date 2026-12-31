import { describe, test, expect } from "bun:test";
import {
  baselineWindowMs,
  fieldOverrideFor,
  resolveAssignmentSettings,
  resolveEffectiveConfig,
} from "./config";
import { collectorFieldPath } from "../field-path";
import type { AnomalySettings } from "../schema";

const defaultTemplate: AnomalySettings = {
  enabled: true,
  baselineWindow: "7d",
  notify: true,
  fieldOverrides: {},
};

describe("Anomaly Engine - Config Override Mechanism", () => {
  test("uses engine defaults when nothing is provided", () => {
    const result = resolveEffectiveConfig("some.field");
    expect(result.enabled).toBe(true);
    expect(result.sensitivity).toBe(1);
    expect(result.confirmationWindow).toBe(3);
    expect(result.direction).toBeUndefined();
    expect(result.driftEnabled).toBe(true);
    expect(result.driftThreshold).toBe(2);
    expect(result.minAbsoluteDelta).toBe(0);
    expect(result.minRelativeDelta).toBe(0);
  });

  test("master enabled toggle cascades from template to assignment to field", () => {
    const template: AnomalySettings = { ...defaultTemplate, enabled: false };
    expect(resolveEffectiveConfig("some.field", template).enabled).toBe(false);

    const assignment: Partial<AnomalySettings> = { enabled: true };
    expect(
      resolveEffectiveConfig("some.field", template, assignment).enabled,
    ).toBe(true);

    // Field override beats both globals.
    const templateWithFieldOff: AnomalySettings = {
      ...defaultTemplate,
      enabled: true,
      fieldOverrides: { "some.field": { enabled: false } },
    };
    expect(
      resolveEffectiveConfig("some.field", templateWithFieldOff).enabled,
    ).toBe(false);
  });

  test("template field override drives sensitivity / confirmation / drift", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: {
        "some.field": {
          sensitivity: "low",
          confirmationWindow: 5,
          driftEnabled: false,
          driftThreshold: 4,
        },
      },
    };
    const result = resolveEffectiveConfig("some.field", template);
    expect(result.sensitivity).toBe(2);
    expect(result.confirmationWindow).toBe(5);
    expect(result.driftEnabled).toBe(false);
    expect(result.driftThreshold).toBe(4);
  });

  test("assignment field override beats template field override", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { "some.field": { sensitivity: "low" } },
    };
    const assignment: Partial<AnomalySettings> = {
      fieldOverrides: { "some.field": { sensitivity: "very-high" } },
    };
    const result = resolveEffectiveConfig("some.field", template, assignment);
    expect(result.sensitivity).toBe(0.5);
  });

  test("schema defaults fill in when no field override is set", () => {
    const result = resolveEffectiveConfig(
      "some.field",
      undefined,
      undefined,
      {
        sensitivity: 1.5,
        confirmationWindow: 5,
        driftEnabled: false,
        driftThreshold: 3,
        minAbsoluteDelta: 50,
        minRelativeDelta: 0.5,
      },
    );
    expect(result.sensitivity).toBe(1.5);
    expect(result.confirmationWindow).toBe(5);
    expect(result.driftEnabled).toBe(false);
    expect(result.driftThreshold).toBe(3);
    expect(result.minAbsoluteDelta).toBe(50);
    expect(result.minRelativeDelta).toBe(0.5);
  });

  test("field override beats schema defaults", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { "some.field": { sensitivity: "high" } },
    };
    const result = resolveEffectiveConfig(
      "some.field",
      template,
      undefined,
      { sensitivity: 1.5 },
    );
    expect(result.sensitivity).toBe(0.7);
  });

  test("template field override sets direction", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { "some.field": { direction: "higher-is-better" } },
    };
    expect(resolveEffectiveConfig("some.field", template).direction).toBe(
      "higher-is-better",
    );
  });

  test("direction is undefined when no override sets it (caller falls back to schema)", () => {
    expect(
      resolveEffectiveConfig("some.field", defaultTemplate).direction,
    ).toBeUndefined();
  });

  test("preserves explicit falsy values", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { "some.field": { driftEnabled: false } },
    };
    expect(resolveEffectiveConfig("some.field", template).driftEnabled).toBe(false);
  });

  test("explicit 0 floor from field override re-enables noise (overrides schema default)", () => {
    const template: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { "some.field": { minAbsoluteDelta: 0 } },
    };
    const result = resolveEffectiveConfig(
      "some.field",
      template,
      undefined,
      { minAbsoluteDelta: 50 },
    );
    expect(result.minAbsoluteDelta).toBe(0);
  });

  test("globals other than enabled are ignored — only fieldOverrides shape detection", () => {
    // The schema doesn't accept sensitivity/confirmationWindow/drift* at the
    // global level anymore, so even if a stale config carries them they
    // would be stripped by Zod parse. This test asserts that the resolver
    // doesn't accidentally read them off the typed AnomalySettings shape.
    const template: AnomalySettings = { ...defaultTemplate };
    const result = resolveEffectiveConfig("some.field", template);
    expect(result.sensitivity).toBe(1);
    expect(result.confirmationWindow).toBe(3);
    expect(result.driftEnabled).toBe(true);
    expect(result.driftThreshold).toBe(2);
  });
});

describe("field overrides are inherited key by key", () => {
  const path = "collectors.healthcheck-http.request.queue";
  const template: AnomalySettings = {
    ...defaultTemplate,
    fieldOverrides: {
      [path]: {
        direction: "lower-is-better",
        sensitivity: "low",
        confirmationWindow: 6,
        minAbsoluteDelta: 200,
      },
    },
  };

  test("a system that changes one key keeps the check's values for the others", () => {
    expect(
      resolveEffectiveConfig(path, template, {
        fieldOverrides: { [path]: { minRelativeDelta: 0.5 } },
      }),
    ).toMatchObject({
      direction: "lower-is-better",
      sensitivity: 2,
      confirmationWindow: 6,
      minAbsoluteDelta: 200,
      minRelativeDelta: 0.5,
    });
  });

  test("a field the check switched off stays off when a system changes another key", () => {
    const off: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { [path]: { enabled: false } },
    };
    expect(
      resolveEffectiveConfig(path, off, { fieldOverrides: { [path]: { confirmationWindow: 4 } } })
        .enabled,
    ).toBe(false);
  });

  test("turning detection off for a system also stops fields the check switches on", () => {
    const on: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: { [path]: { enabled: true } },
    };
    expect(resolveEffectiveConfig(path, on, { enabled: false }).enabled).toBe(false);
    expect(
      resolveEffectiveConfig(path, on, {
        enabled: false,
        fieldOverrides: { [path]: { enabled: true } },
      }).enabled,
    ).toBe(true);
  });

  test("an override of the field reaches every check item of the type, the item itself wins", () => {
    const item = collectorFieldPath({
      collectorId: "healthcheck-http.request",
      instanceId: "a1",
      fieldName: "queue",
    });
    const settings: AnomalySettings = {
      ...defaultTemplate,
      fieldOverrides: {
        queue: { confirmationWindow: 9, driftEnabled: false },
        [path]: { confirmationWindow: 6, minAbsoluteDelta: 5 },
        [item]: { minAbsoluteDelta: 7 },
      },
    };
    expect(resolveEffectiveConfig(item, settings)).toMatchObject({
      confirmationWindow: 6,
      minAbsoluteDelta: 7,
      driftEnabled: false,
    });
    expect(resolveEffectiveConfig(path, settings).minAbsoluteDelta).toBe(5);
    expect(fieldOverrideFor({ fieldOverrides: settings.fieldOverrides, path: "x.other" })).toBe(
      undefined,
    );
  });
});

describe("settings of the whole assignment", () => {
  test("the system's own value wins over the check's", () => {
    expect(
      resolveAssignmentSettings({
        templateConfig: { ...defaultTemplate, notify: false, baselineWindow: "30d" },
        assignmentConfig: { notify: true },
      }),
    ).toEqual({ notify: true, baselineWindowMs: 30 * 86_400_000 });
    expect(
      resolveAssignmentSettings({ templateConfig: undefined, assignmentConfig: undefined }),
    ).toEqual({ notify: true, baselineWindowMs: 7 * 86_400_000 });
  });

  test("reads hours, days and weeks; an unreadable period is the default", () => {
    expect(baselineWindowMs({ window: "12h" })).toBe(12 * 3_600_000);
    expect(baselineWindowMs({ window: "2w" })).toBe(14 * 86_400_000);
    for (const window of ["", "0d", "soon", undefined]) {
      expect(baselineWindowMs({ window })).toBe(7 * 86_400_000);
    }
  });
});
