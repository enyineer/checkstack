import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { MemoryRouter } from "react-router";
import { cleanup, render, waitFor } from "@testing-library/react";
import {
  registerDisplayNameNamespace,
  unregisterDisplayNameNamespace,
} from "@checkstack/frontend-api/host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { healthCheckProblemEvidence } from "./HealthCheckProblemEvidence";
import { healthcheckDisplayNames } from "../definition-names";

afterEach(() => cleanup());

const baseEvidence = {
  checkName: "Login page",
  systemName: "Payments API",
  environmentName: "prod",
  status: "unhealthy",
  runStatus: "unhealthy",
  runAt: "2026-03-01T12:00:00.000Z",
  latencyMs: 231.6,
  sourceLabel: "Local",
  failure: "statusCode equals 200, got 503",
  collectors: [
    { id: "c1", collectorId: "healthcheck-http.request", ok: false, error: null, failedAssertions: ["statusCode equals 200, got 503"] },
  ],
};

/** Render the evidence with the health-check names backed by a fake endpoint. */
function renderEvidence({
  renderer,
  evidence,
}: {
  renderer: typeof healthCheckProblemEvidence;
  evidence: Record<string, unknown>;
}) {
  const Component = renderer.component!;
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <Component kindId={renderer.id} evidence={evidence} moment="open" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return view;
}

describe("healthCheckProblemEvidence", () => {
  beforeEach(() => {
    for (const def of healthcheckDisplayNames) {
      // The real resolvers call the server; the test answers from a table.
      registerDisplayNameNamespace({
        pluginId: "healthcheck",
        def: {
          ...def,
          resolve: async ({ ids }) =>
            Object.fromEntries(
              ids
                .filter((id) => id === "healthcheck-http.request")
                .map((id) => [id, "HTTP request"]),
            ),
        },
      });
    }
  });
  afterEach(() => {
    for (const def of healthcheckDisplayNames) unregisterDisplayNameNamespace({ namespace: def.namespace });
  });

  it("renders the stored evidence with the collector by its name, never its id", async () => {
    const { container } = renderEvidence({ renderer: healthCheckProblemEvidence, evidence: baseEvidence });
    await waitFor(() => expect(container.textContent).toContain("HTTP request"));
    const text = container.textContent ?? "";
    // The problem page heads each column; the renderer must not repeat it.
    expect(text).not.toContain("When it opened");
    expect(text).toContain("Login page");
    expect(text).toContain("232 ms");
    expect(text).toContain("Local");
    expect(text).toContain("statusCode equals 200, got 503");
    expect(text).not.toContain("healthcheck-http.request");
  });

  it("numbers several entries of one collector instead of repeating one name", async () => {
    const { container } = renderEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: {
        ...baseEvidence,
        collectors: [1, 2, 3].map((n) => ({
          id: `c${n}`,
          collectorId: "healthcheck-http.request",
          ok: n === 3,
          error: null,
          failedAssertions: n === 3 ? [] : ["statusCode equals 200, got 503"],
        })),
      },
    });
    await waitFor(() => expect(container.textContent).toContain("HTTP request"));
    const text = container.textContent ?? "";
    expect(text).toContain("HTTP request #1");
    expect(text).toContain("HTTP request #2");
    expect(text).toContain("HTTP request #3");
  });

  it("never shows the id of an uninstalled collector", async () => {
    const { container } = renderEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: {
        ...baseEvidence,
        collectors: [{ id: "x", collectorId: "gone-plugin.gone-collector", ok: false, error: "boom", failedAssertions: [] }],
      },
    });
    await waitFor(() => expect(container.textContent).toContain("Unknown check item"));
    expect(container.textContent).not.toContain("gone-plugin.gone-collector");
  });

  it("renders the optional and nullable fields' fallbacks", () => {
    const { container } = renderEvidence({
      renderer: healthCheckProblemEvidence,
      evidence: { ...baseEvidence, latencyMs: null, sourceLabel: null, failure: null, collectors: [] },
    });
    expect(container.innerHTML).not.toBe("");
    expect(container.textContent).not.toContain("ms");
  });

  it("renders nothing for evidence that no longer matches the kind", () => {
    const { container } = renderEvidence({ renderer: healthCheckProblemEvidence, evidence: { unrelated: true } });
    expect(container.innerHTML).toBe("");
  });
});
