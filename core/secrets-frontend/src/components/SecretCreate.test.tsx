import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  adminPersona,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  teamPersona,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import { SecretsApi, secretsResourceTypes } from "@checkstack/secrets-common";
import { SecretCreate, canSubmitSecret, secretNameProblem } from "./SecretCreate";

afterEach(cleanup);

async function typeInto(el: HTMLElement, value: string): Promise<void> {
  await act(async () => {
    el.focus();
    fireEvent.focusIn(el);
    fireEvent.change(el, { target: { value } });
    fireEvent.keyUp(el);
  });
}

describe("secretNameProblem", () => {
  it("accepts what the secrets plugin accepts and says why not otherwise", () => {
    expect(secretNameProblem({ name: "api_password" })).toBeUndefined();
    expect(secretNameProblem({ name: "prod-key" })).toBeUndefined();
    expect(secretNameProblem({ name: "" })).toBe("Enter a name.");
    expect(secretNameProblem({ name: "1abc" })).toBeDefined();
    expect(secretNameProblem({ name: "has space" })).toBeDefined();
  });
});

const teamsApi = ({ teams }: { teams: Array<{ id: string; name: string }> }) =>
  mockApi(AuthApi, { getMyTeams: async () => ({ teams, managedTeams: [] }) });

describe("canSubmitSecret", () => {
  const ready = { name: "a", value: "v", problem: undefined, pending: false };
  it("lets a global manager create without a team", () => {
    expect(canSubmitSecret({ ...ready, allowGlobal: true, teamId: null })).toBe(true);
  });
  it("makes a team-grant creator pick the owning team", () => {
    expect(canSubmitSecret({ ...ready, allowGlobal: false, teamId: null })).toBe(false);
    expect(canSubmitSecret({ ...ready, allowGlobal: false, teamId: "t1" })).toBe(true);
  });
  it("needs a name, a value and no pending request", () => {
    expect(canSubmitSecret({ ...ready, name: "", allowGlobal: true, teamId: null })).toBe(false);
    expect(canSubmitSecret({ ...ready, value: "", allowGlobal: true, teamId: null })).toBe(false);
    expect(canSubmitSecret({ ...ready, pending: true, allowGlobal: true, teamId: null })).toBe(false);
  });
});

describe("SecretCreate", () => {
  it("creates the secret through the secrets plugin and hands its name back", async () => {
    const created: unknown[] = [];
    const picked: string[] = [];
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [
        teamsApi({ teams: [{ id: "t1", name: "Platform" }] }),
        mockApi(SecretsApi, {
          createSecret: async (input) => {
            created.push(input);
            return { id: "id-1", name: input.name };
          },
        }),
      ],
      ui: <SecretCreate existing={["taken"]} onCreated={(name) => picked.push(name)} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "api_password");
    await typeInto(view.getByLabelText("Value"), "s3cret");
    await act(async () => fireEvent.click(view.getByRole("button", { name: "Create and use" })));
    await view.findByRole("button", { name: /New secret/ });
    expect(created).toEqual([{ name: "api_password", value: "s3cret" }]);
    expect(picked).toEqual(["api_password"]);
  });

  it("refuses a name that exists or is malformed, before any call", async () => {
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [mockApi(SecretsApi, {}), teamsApi({ teams: [] })],
      ui: <SecretCreate existing={["taken"]} onCreated={() => {}} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "taken");
    await typeInto(view.getByLabelText("Value"), "x");
    expect(view.getByText("A secret with this name already exists.")).toBeTruthy();
    expect((view.getByRole("button", { name: "Create and use" }) as HTMLButtonElement).disabled).toBe(true);
    await typeInto(view.getByLabelText("Name"), "bad name");
    expect((view.getByRole("button", { name: "Create and use" }) as HTMLButtonElement).disabled).toBe(true);
    expect(view.calls.filter((call) => call.procedure === "createSecret")).toHaveLength(0);
  });

  it("shows the server's reason when the create fails", async () => {
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [
        teamsApi({ teams: [] }),
        mockApi(SecretsApi, {
          createSecret: async () => {
            throw new Error("The secrets backend is read only.");
          },
        }),
      ],
      ui: <SecretCreate existing={[]} onCreated={() => {}} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "a_secret");
    await typeInto(view.getByLabelText("Value"), "x");
    await act(async () => fireEvent.click(view.getByRole("button", { name: "Create and use" })));
    expect((await view.findByRole("alert")).textContent).toContain("read only");
  });

  it("is not offered to someone who may not create secrets", async () => {
    const view = await renderPlugin({
      as: userPersona({ rules: [] }),
      apis: [mockApi(SecretsApi, {})],
      ui: <SecretCreate existing={[]} onCreated={() => {}} />,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(view.queryByRole("button", { name: /New secret/ })).toBeNull();
  });

  it("a team-grant creator creates through their one team, which is passed as the owner", async () => {
    const created: unknown[] = [];
    const view = await renderPlugin({
      as: teamPersona({ manageableTypes: [secretsResourceTypes.secret], canCreate: true }),
      apis: [
        teamsApi({ teams: [{ id: "t1", name: "Platform" }] }),
        mockApi(SecretsApi, {
          createSecret: async (input) => {
            created.push(input);
            return { id: "id-1", name: input.name };
          },
        }),
      ],
      ui: <SecretCreate existing={[]} onCreated={() => {}} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "team_key");
    await typeInto(view.getByLabelText("Value"), "v");
    await act(async () => fireEvent.click(view.getByRole("button", { name: "Create and use" })));
    await view.findByRole("button", { name: /New secret/ });
    expect(created).toEqual([{ name: "team_key", value: "v", teamId: "t1" }]);
  });

  it("a team-grant creator in several teams cannot submit before choosing the owner", async () => {
    const view = await renderPlugin({
      as: teamPersona({ manageableTypes: [secretsResourceTypes.secret], canCreate: true }),
      apis: [
        teamsApi({ teams: [{ id: "t1", name: "Platform" }, { id: "t2", name: "Data" }] }),
        mockApi(SecretsApi, {}),
      ],
      ui: <SecretCreate existing={[]} onCreated={() => {}} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "team_key");
    await typeInto(view.getByLabelText("Value"), "v");
    expect((view.getByRole("button", { name: "Create and use" }) as HTMLButtonElement).disabled).toBe(true);
    expect(view.calls.filter((call) => call.procedure === "createSecret")).toHaveLength(0);
  });
});
