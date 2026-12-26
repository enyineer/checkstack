import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { SECRET_CLEAR_SENTINEL, secret, toJsonSchema } from "@checkstack/common";
import { z } from "zod";
import { DynamicForm } from "./DynamicForm";
import type { JsonSchema } from "./types";
import { storedPathsNow } from "./storedSecrets.logic";
import { prepareConfigSubmit } from "./configSubmit.logic";
import { loadAjv } from "./ajv-loader";
import { omitKeepExistingSecrets } from "./validation.logic";

const zodSchema = z.object({
  auth: z.object({ user: z.string(), password: secret(), pin: secret().optional() }),
  hooks: z.array(z.object({ url: z.string(), token: secret() })),
  login: z.discriminatedUnion("type", [
    z.object({ type: z.literal("basic"), value: secret() }),
    z.object({ type: z.literal("bearer"), value: secret() }),
  ]),
  headers: z.record(z.string(), secret()),
});
const schema = toJsonSchema(zodSchema) as unknown as JsonSchema;
const loaded = {
  auth: { user: "u" },
  hooks: [{ url: "a" }, { url: "b" }],
  login: { type: "basic" },
  headers: { Authorization: "" },
};
const stored = [
  "auth.password",
  "auth.pin",
  "hooks.0.token",
  "hooks.1.token",
  "login.value",
  "headers.Authorization",
];
const now = (value: Record<string, unknown>) =>
  storedPathsNow({ schema, loaded, value, stored });

const STORED = "A value is stored. Leave empty to keep it.";

function Harness({ onValue }: { onValue?: (value: Record<string, unknown>) => void }) {
  const [value, setValue] = useState<Record<string, unknown>>(loaded);
  return (
    <DynamicForm
      onDefaultsFilled={() => {}}
      schema={schema}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
      keepExistingSecretFields={stored}
    />
  );
}

describe("nested stored secrets in a form", () => {
  it("says stored on every nested secret, and never shows a record of secrets as JSON", () => {
    const { getAllByText, container, queryByText } = render(<Harness />);
    expect(getAllByText(STORED)).toHaveLength(6);
    expect(queryByText(/\(JSON\)/)).toBeNull();
    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(6);
  });

  it("offers Clear on an optional nested secret and sends the sentinel in place", () => {
    const seen: Record<string, unknown>[] = [];
    const { getAllByRole } = render(<Harness onValue={(value) => seen.push(value)} />);
    fireEvent.click(getAllByRole("button", { name: "Clear" })[0]);
    expect(seen.at(-1)?.auth).toEqual({ user: "u", pin: SECRET_CLEAR_SENTINEL });
  });

  it("moves with a list item and stops claiming a secret a save would not keep", () => {
    expect(now(loaded)).toEqual(stored);
    // The first item removed: the second one keeps ITS secret.
    expect(now({ ...loaded, hooks: [{ url: "b" }] })).toContain("hooks.0.token");
    expect(now({ ...loaded, hooks: [{ url: "b" }] })).not.toContain("hooks.1.token");
    // Edited without an id: it must be entered again.
    expect(now({ ...loaded, hooks: [{ url: "a" }, { url: "changed" }] })).toEqual(
      stored.filter((path) => path !== "hooks.1.token"),
    );
    // Another branch, a removed record entry.
    expect(now({ ...loaded, login: { type: "bearer" } })).not.toContain("login.value");
    expect(now({ ...loaded, headers: {} })).not.toContain("headers.Authorization");
  });

  it("submits with nested secrets left blank, without sending them", async () => {
    await loadAjv();
    const value = { ...loaded, auth: { user: "u", password: "" } };
    const result = prepareConfigSubmit({ schema, value, keepExistingSecretFields: stored });
    expect(result).toEqual({ ok: true, config: loaded });
    expect(prepareConfigSubmit({ schema, value }).ok).toBe(false);
  });

  it("keeps a typed nested secret in the submitted config", () => {
    expect(
      omitKeepExistingSecrets({
        schema,
        value: { auth: { password: "typed" }, hooks: [{ url: "a", token: "" }] },
        keepExistingSecretFields: stored,
      }),
    ).toEqual({ auth: { password: "typed" }, hooks: [{ url: "a" }] });
  });
});
