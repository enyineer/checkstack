import "@checkstack/test-utils-frontend/setup";
import { afterAll, beforeEach, describe, expect, it, mock } from "bun:test";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { LogPattern } from "@checkstack/logstream-common";
import * as realFrontendApi from "@checkstack/frontend-api";
import * as realAccessHooks from "../../hooks/usePatternAlertAccess";

// Snapshot the real modules before mocking so the stubs can be undone (module
// mocks are process-global and `mock.restore()` does not undo them).
const realFrontendApiModule = { ...realFrontendApi };
const realAccessHooksModule = { ...realAccessHooks };

type Issue = { path: Array<string | number>; message: string };

/** What the stubbed clients answer; each test sets what it needs. */
const state = {
  alerts: [] as Array<{ id: string; name: string }>,
  alertsLoading: false,
  validateResult: { valid: true, errors: [] as Issue[] },
  validateCalls: [] as unknown[],
  createCalls: [] as unknown[],
  createAllowed: true,
  invalidated: [] as unknown[],
};

const SYSTEMS = [
  { id: "sys-1", name: "Payments API" },
  { id: "sys-2", name: "Checkout Web" },
];

mock.module("@checkstack/frontend-api", () => ({
  ...realFrontendApiModule,
  useQueryClient: () => ({
    invalidateQueries: (options: unknown) => {
      state.invalidated.push(options);
      return Promise.resolve();
    },
  }),
  usePluginClient: (api: { pluginId: string }) => {
    if (api.pluginId === "logstream") {
      return {
        listSystemLinks: {
          useGatedQuery: () =>
            realFrontendApi.staticRead({
              state: "ready",
              data: { systemIds: ["sys-2"] },
            }),
        },
        listPatternAlerts: {
          useGatedQuery: () =>
            state.alertsLoading
              ? realFrontendApi.staticRead({ state: "loading" })
              : realFrontendApi.staticRead({
                  state: "ready",
                  data: { alerts: state.alerts },
                }),
        },
      };
    }
    return {
      validateConfiguration: {
        useMutation: (options: {
          onSuccess: (result: typeof state.validateResult) => void;
        }) => ({
          isPending: false,
          mutate: (draft: unknown) => {
            state.validateCalls.push(draft);
            options.onSuccess(state.validateResult);
          },
        }),
      },
      createAndAssign: {
        useGatedMutation: (options: {
          onSuccess: (configuration: { id: string; name: string }) => void;
        }) => ({
          allowed: state.createAllowed,
          isPending: false,
          mutate: (input: unknown) => {
            state.createCalls.push(input);
            options.onSuccess({ id: "check-9", name: "Log alert: boom (api)" });
          },
        }),
      },
    };
  },
}));

mock.module("../../hooks/usePatternAlertAccess", () => ({
  ...realAccessHooksModule,
  useManageableSystems: () => ({ systems: SYSTEMS, loading: false }),
}));

afterAll(() => {
  mock.module("@checkstack/frontend-api", () => realFrontendApiModule);
  mock.module("../../hooks/usePatternAlertAccess", () => realAccessHooksModule);
});

const { ToastProvider } = await import("@checkstack/ui");
const { CreatePatternAlertDialog } = await import("./CreatePatternAlertDialog");

const pattern = {
  id: "pat-1",
  streamId: "stream-1",
  template: "Connection to <*> refused",
  band: "error",
} as unknown as LogPattern;

function renderDialog({ onClose = () => {} }: { onClose?: () => void } = {}) {
  return render(
    <MemoryRouter>
      <ToastProvider>
        <CreatePatternAlertDialog
          pattern={pattern}
          streamName="api"
          onClose={onClose}
        />
      </ToastProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  state.alerts = [];
  state.alertsLoading = false;
  state.validateResult = { valid: true, errors: [] };
  state.validateCalls = [];
  state.createCalls = [];
  state.createAllowed = true;
  state.invalidated = [];
});

describe("CreatePatternAlertDialog", () => {
  it("renders the form with the severity-based defaults", () => {
    const view = renderDialog();

    expect(view.getByText("Alert when this pattern appears")).toBeTruthy();
    expect(view.baseElement.textContent).toContain("Connection to");
    // An error pattern alerts on the first line within five minutes.
    expect((view.getByLabelText("Alert at this many lines") as HTMLInputElement).value).toBe("1");
    // The window is a duration input: 5 in minutes.
    expect((view.getByLabelText("Within") as HTMLInputElement).value).toBe("5");
    expect(
      (view.getByRole("button", { name: "Review alert" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("previews the alert after validating the draft against the registries", async () => {
    const view = renderDialog();

    fireEvent.click(view.getByRole("button", { name: "Review alert" }));

    await waitFor(() => {
      expect(
        view.getByText(/Down when this pattern appears at least once/),
      ).toBeTruthy();
    });
    expect(state.validateCalls).toHaveLength(1);
    expect(state.validateCalls[0]).toMatchObject({
      strategyId: "logstream.logstream",
      config: { streamId: "stream-1" },
    });
    // Nothing is created by previewing.
    expect(state.createCalls).toHaveLength(0);
  });

  it("shows every validation issue and does not offer to create an invalid alert", async () => {
    state.validateResult = {
      valid: false,
      errors: [
        {
          path: ["collectors", 0, "config", "patternId"],
          message: "An alert for this pattern already exists.",
        },
      ],
    };
    const view = renderDialog();

    fireEvent.click(view.getByRole("button", { name: "Review alert" }));

    await waitFor(() => {
      expect(view.getByText("The alert did not validate")).toBeTruthy();
    });
    expect(
      view.getByText(/An alert for this pattern already exists\./),
    ).toBeTruthy();
    expect(
      (view.getByRole("button", { name: "Create alert" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  it("creates the alert on the chosen system and links to it", async () => {
    const view = renderDialog();

    fireEvent.click(view.getByRole("button", { name: "Review alert" }));
    const create = await view.findByRole("button", { name: "Create alert" });
    fireEvent.click(create);

    await waitFor(() => {
      expect(view.getByText("Alert created")).toBeTruthy();
    });
    expect(state.createCalls).toHaveLength(1);
    expect(state.createCalls[0]).toMatchObject({
      // Defaults to the stream's linked system, listed first.
      systemId: "sys-2",
      enabled: true,
      configuration: { strategyId: "logstream.logstream" },
    });
    const link = view.getByRole("link", { name: "Log alert: boom (api)" });
    expect(link.getAttribute("href")).toContain("check-9");
    // The pattern's alert lists refresh.
    expect(state.invalidated).toContainEqual({ queryKey: [["logstream"]] });
  });

  it("shows and links the existing alert instead of creating another", () => {
    state.alerts = [{ id: "check-1", name: "Log alert: refused (api)" }];
    const view = renderDialog();

    expect(view.getByText("This pattern already has an alert")).toBeTruthy();
    const link = view.getByRole("link", { name: "Log alert: refused (api)" });
    expect(link.getAttribute("href")).toContain("check-1");
    // No form, no way to create a second one.
    expect(view.queryByRole("button", { name: "Review alert" })).toBeNull();
    expect(view.queryByRole("button", { name: "Create alert" })).toBeNull();
    expect(state.createCalls).toHaveLength(0);
  });

  it("holds back the review until the existing-alert lookup has answered", () => {
    state.alertsLoading = true;
    const view = renderDialog();

    expect(
      (view.getByRole("button", { name: "Review alert" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });
});
