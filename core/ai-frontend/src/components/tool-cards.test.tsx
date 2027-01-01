import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { act, render } from "@checkstack/test-utils-frontend";
import * as realFrontendApi from "@checkstack/frontend-api";
import type { AppliedCard, ConfirmCard } from "../lib/stream-parser";

const fireEvent = {
  click: (element: HTMLElement) => act(() => element.click()),
};

// happy-dom has no layout; give the value tree's scroll container a size so
// its virtualizer mounts rows.
const sizeProps = ["offsetHeight", "offsetWidth", "clientHeight", "clientWidth"] as const;
const originalSizes = sizeProps.map((prop) =>
  Object.getOwnPropertyDescriptor(HTMLElement.prototype, prop),
);
beforeAll(() => {
  for (const prop of sizeProps) {
    Object.defineProperty(HTMLElement.prototype, prop, { configurable: true, get: () => 600 });
  }
});
afterAll(() => {
  sizeProps.forEach((prop, index) => {
    const original = originalSizes[index];
    if (original) Object.defineProperty(HTMLElement.prototype, prop, original);
  });
});

/**
 * Render coverage for the assistant's confirm and applied cards. These are
 * only reachable in the browser with a live AI provider; the local test
 * instance has none that may be called (the only connection is external), so
 * the cards are pinned here with a fake `applyTool` mutation instead.
 */

const applied: Array<{ token: string }> = [];
let succeed = true;
const fakeClient = {
  applyTool: {
    useMutation: ({
      onSuccess,
      onError,
    }: {
      onSuccess?: () => void;
      onError?: (error: unknown) => void;
    }) => ({
      isPending: false,
      mutate: (input: { token: string }) => {
        applied.push(input);
        if (succeed) onSuccess?.();
        else onError?.(new Error("Proposal expired"));
      },
    }),
  },
};

const realFrontendApiModule = { ...realFrontendApi };
mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  usePluginClient: () => fakeClient,
}));
afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
});

const { ConfirmCardView } = await import("./ConfirmCardView");
const { AppliedCardView } = await import("./AppliedCardView");

const createCard: ConfirmCard = {
  toolName: "catalog.createSystem",
  effect: "mutate",
  summary: "Create system Payments API",
  token: "tok-1",
  payload: { name: "Payments API", owner: { team: "Payments" }, tags: ["prod", "eu"] },
  expiresAt: "2026-12-11T12:00:00Z",
};

beforeEach(() => {
  applied.length = 0;
  succeed = true;
});

describe("ConfirmCardView", () => {
  it("shows the summary, the tool, the effect and readable rows, raw JSON only behind Raw", () => {
    const { getByText, queryByText, getByRole } = render(<ConfirmCardView card={createCard} toolTitle="Create system" />);
    expect(getByText("Create system Payments API")).toBeTruthy();
    expect(getByText("Create system")).toBeTruthy();
    expect(getByText("Changes data")).toBeTruthy();
    expect(getByText("Preview")).toBeTruthy();
    // Readable rows derived from the payload, not a JSON tree.
    expect(getByText("Owner > Team")).toBeTruthy();
    expect(getByText("prod, eu")).toBeTruthy();
    expect(queryByText(/"Payments API"/)).toBeNull();
    fireEvent.click(getByRole("button", { name: /Raw/ }));
    expect(getByText(/"Payments API"/)).toBeTruthy();
  });

  it("prefers the backend's readable details over the payload", () => {
    const { getByText, queryByText } = render(
      <ConfirmCardView
        toolTitle="Create system"
        card={{
          ...createCard,
          payload: { strategyId: "healthcheck-http.http", config: {}, assignToSystemId: "0b1c" },
          details: [
            { label: "Type", value: "HTTP" },
            { label: "Assigned to", value: "Checkout API" },
          ],
        }}
      />,
    );
    expect(getByText("Checkout API")).toBeTruthy();
    expect(queryByText("0b1c")).toBeNull();
    expect(queryByText(/healthcheck-http\.http/)).toBeNull();
  });

  it("applies with the single-use token and reports the decision", () => {
    const decisions: string[] = [];
    const { getByRole, getByText } = render(
      <ConfirmCardView toolTitle="Create system" card={createCard} onDecision={({ decision }) => decisions.push(decision)} />,
    );
    fireEvent.click(getByRole("button", { name: /Apply/ }));
    expect(applied).toEqual([{ token: "tok-1" }]);
    expect(decisions).toEqual(["apply"]);
    expect(getByText("Applied.")).toBeTruthy();
  });

  it("declines without calling applyTool", () => {
    const decisions: string[] = [];
    const { getByRole, getByText } = render(
      <ConfirmCardView toolTitle="Create system" card={createCard} onDecision={({ decision }) => decisions.push(decision)} />,
    );
    fireEvent.click(getByRole("button", { name: /Decline/ }));
    expect(applied).toEqual([]);
    expect(decisions).toEqual(["decline"]);
    expect(getByText("Declined.")).toBeTruthy();
  });

  it("keeps the buttons and shows the error when apply fails", () => {
    succeed = false;
    const { getByRole, getByText } = render(<ConfirmCardView card={createCard} toolTitle="Create system" />);
    fireEvent.click(getByRole("button", { name: /Apply/ }));
    expect(getByText("Proposal expired")).toBeTruthy();
    expect(getByRole("button", { name: /Apply/ })).toBeTruthy();
  });

  it("shows what an update changes, old and new, instead of the payload", () => {
    const { getByText, queryByText } = render(
      <ConfirmCardView
        toolTitle="Create system"
        card={{
          ...createCard,
          effect: "destructive",
          summary: "Rename system",
          changes: [
            { label: "Runs every", before: "1 minute", after: "2 minutes" },
            { label: "Description", after: "Takes money" },
          ],
        }}
      />,
    );
    expect(getByText("Deletes data")).toBeTruthy();
    expect(getByText("Runs every")).toBeTruthy();
    expect(getByText("1 minute")).toBeTruthy();
    expect(getByText("2 minutes")).toBeTruthy();
    expect(getByText("Not set")).toBeTruthy();
    expect(queryByText(/"tags"|tags:/)).toBeNull();
  });
});

describe("AppliedCardView", () => {
  const appliedCard: AppliedCard = {
    toolName: "catalog.createSystem",
    summary: "Created system Payments API",
    result: { id: "sys-1", name: "Payments API" },
  };

  it("shows the applied result as readable rows with no apply buttons", () => {
    const { getByText, queryByRole } = render(<AppliedCardView card={appliedCard} toolTitle="Create system" />);
    expect(getByText("Created system Payments API")).toBeTruthy();
    expect(getByText("Applied")).toBeTruthy();
    expect(getByText("Result")).toBeTruthy();
    expect(getByText("Payments API")).toBeTruthy();
    expect(queryByRole("button", { name: /Apply/ })).toBeNull();
  });

  it("shows what an auto-applied update changed", () => {
    const { getByText } = render(
      <AppliedCardView
        toolTitle="Update system"
        card={{ ...appliedCard, changes: [{ label: "Name", before: "Old", after: "New" }] }}
      />,
    );
    expect(getByText("Changes")).toBeTruthy();
  });

  it("shows nothing below the header for a null result", () => {
    const { queryByText } = render(<AppliedCardView toolTitle="Create system" card={{ ...appliedCard, result: null }} />);
    expect(queryByText("Result")).toBeNull();
  });
});
