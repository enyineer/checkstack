import { describe, expect, it } from "bun:test";
import { buildTemplateContext } from "@checkstack/healthcheck-execution";
import type { CollectorRunContext } from "@checkstack/healthcheck-backend-api";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import {
  renderEnvironmentTemplates,
  renderStepTemplates,
  templateContextOf,
} from "./templating";

const runContext: CollectorRunContext = {
  check: { id: "c1", name: "Login", intervalSeconds: 60 },
  system: { id: "s1", name: "Shop", metadata: { tier: "gold" } },
  environment: { id: "e1", name: "staging", fields: { baseUrl: "https://staging.test" } },
};

describe("templateContextOf", () => {
  it("matches the context the platform renders x-templatable fields with", () => {
    expect(JSON.parse(JSON.stringify(templateContextOf({ runContext })))).toEqual(
      JSON.parse(JSON.stringify(buildTemplateContext(runContext))),
    );
  });

  it("has an empty environment for an env-less run", () => {
    expect(templateContextOf({ runContext: { ...runContext, environment: undefined } }).environment).toEqual({});
  });
});

describe("renderEnvironmentTemplates", () => {
  const context = templateContextOf({ runContext });

  it("renders environment and system templates", () => {
    expect(
      renderEnvironmentTemplates({
        text: "{{ environment.baseUrl }}/shop/{{ system.metadata.tier }}",
        context,
      }),
    ).toBe("https://staging.test/shop/gold");
  });

  it("leaves secret and step references untouched (the template engine would mangle them)", () => {
    expect(
      renderEnvironmentTemplates({
        text: "{{ environment.baseUrl }}?pw=${{ env.APP_PASSWORD }}&n=${{ steps.grab.value }}",
        context,
      }),
    ).toBe("https://staging.test?pw=${{ env.APP_PASSWORD }}&n=${{ steps.grab.value }}");
  });

  it("a text without templates is returned as is", () => {
    expect(renderEnvironmentTemplates({ text: "plain ${{ env.X }}", context })).toBe(
      "plain ${{ env.X }}",
    );
  });
});

describe("renderStepTemplates", () => {
  it("renders locator and value strings but never identity or script code", () => {
    const steps: BrowserStep[] = [
      { id: "open", type: "goto", url: "{{ environment.baseUrl }}/login" },
      {
        id: "find",
        type: "click",
        name: "{{ environment.baseUrl }}",
        target: { text: "Sign in to {{ system.name }}", fallbacks: [{ css: "#go" }] },
      },
      { id: "script", type: "script", code: "return '{{ environment.baseUrl }}'" },
    ];
    const rendered = renderStepTemplates({ steps, runContext });
    expect(rendered[0]).toMatchObject({ url: "https://staging.test/login" });
    expect(rendered[1]).toMatchObject({
      name: "{{ environment.baseUrl }}",
      target: { text: "Sign in to Shop" },
    });
    expect(rendered[2]).toMatchObject({ code: "return '{{ environment.baseUrl }}'" });
    // The input is not mutated.
    expect(steps[0]).toMatchObject({ url: "{{ environment.baseUrl }}/login" });
  });
});
