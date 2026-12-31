import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  typeInto,
  userPersona,
  waitFor,
} from "@checkstack/test-utils-frontend";
import {
  mergePartialUpdate,
  sandboxPolicySchema,
  type SandboxPolicy,
} from "@checkstack/common";
import {
  ScriptPackagesApi,
  scriptSandboxAccess,
} from "@checkstack/script-packages-common";
import { SandboxSettingsPage } from "./SandboxSettingsPage";

afterEach(() => cleanup());

const setup = async () => {
  let policy: SandboxPolicy = sandboxPolicySchema.parse({
    network: { mode: "allowlist", allow: ["10.0.0.0/8"] },
    resources: { maxProcesses: 256 },
  });
  let reads = 0;
  const view = await renderPlugin({
    ui: <SandboxSettingsPage />,
    as: userPersona({ rules: [scriptSandboxAccess.manage.qualifiedId] }),
    apis: [
      mockApi(ScriptPackagesApi, {
        getSandboxPolicy: async () => {
          reads += 1;
          return structuredClone(policy);
        },
        setSandboxPolicy: async (input) => {
          // Like the server: a limit left out keeps its value, `null` removes it.
          const { resources, ...layers } = input;
          const limits = Object.entries({ ...policy.resources, ...resources });
          policy = sandboxPolicySchema.parse({
            ...mergePartialUpdate({
              schema: sandboxPolicySchema,
              current: policy,
              update: layers,
            }),
            resources: Object.fromEntries(limits.filter(([, limit]) => limit !== null)),
          });
          return policy;
        },
      }),
    ],
  });
  const processes = () =>
    view.getByLabelText(/Programs at the same time/) as HTMLInputElement;
  await waitFor(() => expect(processes().value).toBe("256"));
  /** What the browser does when the person comes back to the tab. */
  const readAgain = async () => {
    const before = reads;
    await view.refetchAll();
    await waitFor(() => expect(reads).toBeGreaterThan(before));
  };
  return {
    view,
    processes,
    readAgain,
    change: (next: Partial<SandboxPolicy>) => {
      policy = { ...policy, ...next };
    },
    stored: () => policy,
  };
};

describe("SandboxSettingsPage", () => {
  it("keeps what was typed when the same policy is read again", async () => {
    const { processes, readAgain } = await setup();
    typeInto({ element: processes(), value: "99" });
    await readAgain();
    expect(processes().value).toBe("99");
  });

  it("keeps the edit and follows a change someone else saved", async () => {
    const { view, processes, readAgain, change } = await setup();
    typeInto({ element: processes(), value: "99" });
    change({
      network: {
        mode: "allowlist",
        allow: ["192.168.0.0/16"],
        denyLinkLocalAndMetadata: true,
      },
    });
    await readAgain();
    await waitFor(() =>
      expect(view.getByDisplayValue("192.168.0.0/16")).toBeTruthy(),
    );
    expect(processes().value).toBe("99");
  });

  it("removes a limit when its field is emptied", async () => {
    const { view, processes, stored } = await setup();
    typeInto({ element: processes(), value: "" });
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(stored().resources).not.toHaveProperty("maxProcesses"));
    expect(processes().value).toBe("");
  });

  it("is clean again after a save", async () => {
    const { view, processes, stored } = await setup();
    typeInto({ element: processes(), value: "99" });
    fireEvent.click(view.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(view.queryByRole("button", { name: "No changes" })).toBeTruthy(),
    );
    expect(stored().resources.maxProcesses).toBe(99);
    expect(processes().value).toBe("99");
  });
});
