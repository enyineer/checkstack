/**
 * Guard: the ready-made templates `healthcheck-presets-backend` contributes to
 * the HTTP strategy are valid for it. The presets plugin names the strategy
 * and collector by string (it must not depend on another plugin's backend), so
 * nothing at compile time ties those strings to the real ones. This test does:
 * the qualified strategy id is the real one, every item's config parses with
 * the real request collector, every starting rule is valid against the real
 * result contract, and the strategy config (with credentials filled in) parses.
 */
import { describe, expect, it } from "bun:test";
import { normalizeAssertionSet, validateAssertionSet } from "../core/common/src/index.ts";
import { RequestCollector, requestResultContract } from "../plugins/healthcheck-http-backend/src/request-collector.ts";
import { HttpHealthCheckStrategy } from "../plugins/healthcheck-http-backend/src/strategy.ts";
import { HTTP_STRATEGY_ID, presetTemplates } from "../plugins/healthcheck-presets-backend/src/templates.ts";

describe("healthcheck presets", () => {
  it("target the HTTP strategy by its real qualified id", () => {
    expect(`healthcheck-http.${new HttpHealthCheckStrategy().id}`).toBe(HTTP_STRATEGY_ID);
    expect(`healthcheck-http.${new RequestCollector().id}`).toBe("healthcheck-http.request");
  });

  for (const template of presetTemplates) {
    it(`${template.id}: config and rules are valid for the HTTP strategy`, () => {
      const strategy = new HttpHealthCheckStrategy();
      // Basic auth is preselected; the user supplies the credentials.
      expect(() =>
        strategy.config.validate({ ...template.config, authUsername: "user", authPassword: "pass" }),
      ).not.toThrow();
      const collector = new RequestCollector();
      for (const item of template.collectors) {
        expect(() => collector.config.validate(item.config ?? {})).not.toThrow();
        expect(
          validateAssertionSet({
            set: normalizeAssertionSet(item.assertions ?? []),
            assertable: requestResultContract.toDto().assertable,
          }),
        ).toEqual([]);
      }
    });
  }
});
