import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
import {
  registerDisplayNameNamespace,
  unregisterDisplayNameNamespace,
} from "@checkstack/frontend-api/host";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DefinitionName } from "./DefinitionName";

afterEach(cleanup);

const calls: string[][] = [];

function wrap(children: React.ReactNode) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

describe("DefinitionName", () => {
  beforeEach(() => {
    calls.length = 0;
    registerDisplayNameNamespace({
      pluginId: "demo",
      def: {
        namespace: "demo-collector",
        noun: "collector",
        resolve: async ({ ids }) => {
          calls.push(ids);
          return Object.fromEntries(
            ids.filter((id) => id === "demo.known").map((id) => [id, "Known collector"]),
          );
        },
      },
    });
  });
  afterEach(() => unregisterDisplayNameNamespace({ namespace: "demo-collector" }));

  it("shows the saved label without any lookup and never the id as text", () => {
    const { container } = render(
      wrap(<DefinitionName namespace="demo-collector" id="demo.known" saved="Frozen" />),
    );
    const span = container.querySelector("[data-definition-name]")!;
    expect(span.textContent).toBe("Frozen");
    // The raw id is never visible text, only the hover tooltip.
    expect(container.textContent).not.toContain("demo.known");
    expect(calls).toHaveLength(0);
  });

  it("shows a skeleton while loading, then the registry name", async () => {
    const { container } = render(wrap(<DefinitionName namespace="demo-collector" id="demo.known" />));
    expect(container.querySelector("[data-definition-name]")).toBeNull();
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
    await waitFor(() =>
      expect(container.querySelector("[data-definition-name]")?.textContent).toBe("Known collector"),
    );
  });

  it("shows Unknown {noun} only once the lookup says the id is gone, never the id", async () => {
    const { container } = render(wrap(<DefinitionName namespace="demo-collector" id="demo.gone" />));
    await waitFor(() =>
      expect(container.querySelector("[data-definition-name]")?.textContent).toBe("Unknown collector"),
    );
    expect(container.textContent).not.toContain("demo.gone");
  });

  it("asks ONE batch for many rows of a namespace and dedupes the same id", async () => {
    render(
      wrap(
        <>
          <DefinitionName namespace="demo-collector" id="demo.known" />
          <DefinitionName namespace="demo-collector" id="demo.known" />
          <DefinitionName namespace="demo-collector" id="demo.other" />
        </>,
      ),
    );
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.toSorted()).toEqual(["demo.known", "demo.other"]);
  });
});
