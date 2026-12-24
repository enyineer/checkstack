import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import {
  act,
  mockApi,
  renderPlugin,
  waitFor,
} from "@checkstack/test-utils-frontend";
import { HealthCheckApi } from "@checkstack/healthcheck-common";
import { PushApi, type PushEndpoint } from "@checkstack/healthcheck-push-common";
import { plugin } from "./plugin";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";
const registerPart = () => () => {};

const endpoint = (overrides: Partial<PushEndpoint> = {}): PushEndpoint => ({
  environmentId: null,
  environmentName: null,
  hasToken: false,
  tokenCreatedAt: null,
  lastPingAt: null,
  lastPingStatus: null,
  lastStartAt: null,
  nextDeadline: null,
  state: "no-endpoint",
  ...overrides,
});

const healthApi = ({ push }: { push: boolean }) =>
  mockApi(HealthCheckApi, {
    getConfiguration: async () =>
      ({ id: "cfg-1", name: "Nightly", strategyId: push ? "healthcheck-push.push" : "healthcheck-http.http" }) as never,
    getStrategies: async () =>
      [
        {
          id: "healthcheck-push.push",
          displayName: "Push",
          capabilities: { execution: "push" },
        },
        { id: "healthcheck-http.http", displayName: "HTTP", capabilities: {} },
      ] as never,
  });

const props = { configurationId: "cfg-1", systemId: "sys-1", readOnly: false, registerPart };

describe("the push endpoints section", () => {
  it("offers to create the URL, then reveals it ONCE with its snippets", async () => {
    let endpoints = [endpoint()];
    const view = await renderPlugin({
      plugin,
      extension: "healthcheck-push.editor.push-endpoints",
      extensionProps: props,
      apis: [
        healthApi({ push: true }),
        mockApi(PushApi, {
          listEndpoints: async () => ({ expectStartPing: false, endpoints }),
          createEndpoint: async () => {
            endpoints = [endpoint({ hasToken: true, state: "waiting" })];
            return { token: TOKEN, path: `/api/push/${TOKEN}` };
          },
        }),
      ],
    });

    expect(await view.findByText("Ping URL")).toBeTruthy();
    const create = await view.findByRole("button", { name: /create url/i });
    await act(async () => create.click());

    // The token appears in the one-time reveal, in the URL and the snippets.
    await waitFor(() => expect(document.body.textContent).toContain(`/api/push/${TOKEN}`));
    expect(view.getByRole("dialog", { name: "Copy your ping URL now" })).toBeTruthy();
    expect(view.getByText("You will not see it again.")).toBeTruthy();
    expect(view.getByRole("tab", { name: "crontab" })).toBeTruthy();

    // Once dismissed it is gone for good: reads never carry it.
    await act(async () => view.getByRole("button", { name: /i have saved it/i }).click());
    await waitFor(() => expect(document.body.textContent).not.toContain(TOKEN));
    expect(view.container.textContent).toContain("shown once");
  });

  it("shows last call and next deadline for an existing URL, and never a token", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "healthcheck-push.editor.push-endpoints",
      extensionProps: props,
      apis: [
        healthApi({ push: true }),
        mockApi(PushApi, {
          listEndpoints: async () => ({
            expectStartPing: false,
            endpoints: [
              endpoint({
                environmentId: "prod",
                environmentName: "Production",
                hasToken: true,
                state: "ok",
                lastPingAt: new Date(Date.now() - 120_000).toISOString(),
                lastPingStatus: "ok",
                nextDeadline: new Date(Date.now() + 3_600_000).toISOString(),
              }),
            ],
          }),
        }),
      ],
    });
    expect(await view.findByText("Production")).toBeTruthy();
    expect(view.container.textContent).toContain("Last call");
    expect(view.container.textContent).toContain("Next call due");
    expect(view.getByRole("button", { name: /replace url/i })).toBeTruthy();
  });

  it("renders nothing for a check that is not a push check", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "healthcheck-push.editor.push-endpoints",
      extensionProps: props,
      apis: [healthApi({ push: false }), mockApi(PushApi, {})],
    });
    // Give the reads time to resolve, then expect an empty section.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.queryByText("Ping URL")).toBeNull();
    expect(view.calls.some((call) => call.procedure === "listEndpoints")).toBe(false);
  });

  it("a read-only caller sees the state but no create, rotate or remove", async () => {
    const view = await renderPlugin({
      plugin,
      extension: "healthcheck-push.editor.push-endpoints",
      extensionProps: { ...props, readOnly: true },
      apis: [
        healthApi({ push: true }),
        mockApi(PushApi, {
          listEndpoints: async () => ({ expectStartPing: false, endpoints: [endpoint()] }),
        }),
      ],
    });
    expect(await view.findByText("Ping URL")).toBeTruthy();
    expect(view.queryByRole("button", { name: /create url/i })).toBeNull();
  });
});
