import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent } from "@testing-library/react";
import {
  adminPersona,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { SecretsApi } from "@checkstack/secrets-common";
import { SecretCreate, secretNameProblem } from "./SecretCreate";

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

describe("SecretCreate", () => {
  it("creates the secret through the secrets plugin and hands its name back", async () => {
    const created: unknown[] = [];
    const picked: string[] = [];
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [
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
    await act(async () => fireEvent.click(view.getByRole("button", { name: "Create and insert" })));
    await view.findByRole("button", { name: /New secret/ });
    expect(created).toEqual([{ name: "api_password", value: "s3cret" }]);
    expect(picked).toEqual(["api_password"]);
  });

  it("refuses a name that exists or is malformed, before any call", async () => {
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [mockApi(SecretsApi, {})],
      ui: <SecretCreate existing={["taken"]} onCreated={() => {}} />,
    });
    await act(async () => fireEvent.click(await view.findByRole("button", { name: /New secret/ })));
    await typeInto(view.getByLabelText("Name"), "taken");
    await typeInto(view.getByLabelText("Value"), "x");
    expect(view.getByText("A secret with this name already exists.")).toBeTruthy();
    expect((view.getByRole("button", { name: "Create and insert" }) as HTMLButtonElement).disabled).toBe(true);
    await typeInto(view.getByLabelText("Name"), "bad name");
    expect((view.getByRole("button", { name: "Create and insert" }) as HTMLButtonElement).disabled).toBe(true);
    expect(view.calls).toHaveLength(0);
  });

  it("shows the server's reason when the create fails", async () => {
    const view = await renderPlugin({
      as: adminPersona(),
      apis: [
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
    await act(async () => fireEvent.click(view.getByRole("button", { name: "Create and insert" })));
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
});
