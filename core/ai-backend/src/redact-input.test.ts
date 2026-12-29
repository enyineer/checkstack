import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { secret } from "@checkstack/common";
import {
  createToolInputRedactor,
  maskSecretValues,
  maskedValueIssues,
  redactToolCallInputs,
} from "./redact-input";

const redact = createToolInputRedactor();
const SetSecret = z.object({ name: z.string(), value: secret().min(1) });

describe("createToolInputRedactor", () => {
  test("masks what the input schema marks as a secret, and nothing else", async () => {
    const { value, secrets } = await redact({
      schema: SetSecret,
      input: { name: "PROD_DB", value: "hunter2-prod" },
    });
    expect(value).toMatchObject({ name: "PROD_DB" });
    expect(JSON.stringify(value)).not.toContain("hunter2");
    expect(secrets).toEqual(["hunter2-prod"]);
  });

  test("masks fields of a free-form config by name", async () => {
    const { value } = await redact({
      schema: z.object({ config: z.record(z.string(), z.unknown()) }),
      input: { config: { host: "db.example.test", auth: { password: "hunter2-prod" } } },
    });
    expect(value).toMatchObject({ config: { host: "db.example.test" } });
    expect(JSON.stringify(value)).not.toContain("hunter2");
  });

  test("keeps a reference to a stored secret readable", async () => {
    const input = { config: { password: "${{ secrets.DB }}", token: "Bearer ${{ secrets.API }}" } };
    const { value, secrets } = await redact({
      schema: z.object({ config: z.record(z.string(), z.unknown()) }),
      input,
    });
    expect(value).toEqual(input);
    expect(secrets).toEqual([]);
  });
});

describe("literal text next to a reference", () => {
  const VALUE = "hunter2-${{ secrets.PROD_DB }}-x";
  const MASKED = "[REDACTED]${{ secrets.PROD_DB }}[REDACTED]";

  test.each([
    ["a secret field", z.object({ config: z.object({ authToken: secret() }) })],
    ["a field matched by name", z.object({ config: z.record(z.string(), z.unknown()) })],
  ])("%s hides the text and names the stored secret", async (_name, schema) => {
    const { value, secrets } = await redact({
      schema,
      input: { config: { authToken: VALUE } },
    });
    expect(value).toEqual({ config: { authToken: MASKED } });
    // A copy of the draft elsewhere reads the same.
    expect(maskSecretValues({ value: `authToken: ${VALUE}`, secrets })).toBe(
      `authToken: ${MASKED}`,
    );
    expect(maskSecretValues({ value: "I sent hunter2-", secrets })).not.toContain("hunter2");
  });

  test("a second pass changes nothing", async () => {
    const input = { config: { password: MASKED } };
    const again = await redact({
      schema: z.object({ config: z.record(z.string(), z.unknown()) }),
      input,
    });
    expect(again).toEqual({ value: input, secrets: [] });
  });

  test("a value that repeats a secret's name does not hide the name", async () => {
    const input = {
      config: {
        password: "PROD_DB",
        token: "PROD_DB${{ secrets.PROD_DB }}",
        secretEnv: { KEY: "OTHER_DB" },
        apiKey: "OTHER_DB",
      },
    };
    const { value, secrets } = await redact({
      schema: z.object({ config: z.record(z.string(), z.unknown()) }),
      input,
    });
    expect(maskSecretValues({ value, secrets })).toEqual({
      config: {
        password: "[REDACTED]",
        token: "[REDACTED]${{ secrets.PROD_DB }}",
        secretEnv: { KEY: "OTHER_DB" },
        apiKey: "[REDACTED]",
      },
    });
  });
});

describe("a script's mapping to stored secrets", () => {
  const schema = z.object({ config: z.record(z.string(), z.unknown()) });

  test("shows which stored secret a call uses, in both forms", async () => {
    const input = {
      config: { secretEnv: { API_TOKEN: "PROD_DB", PASSWORD: "${{ secrets.CI }}" } },
    };
    const { value, secrets } = await redact({ schema, input });
    expect(value).toEqual(input);
    expect(secrets).toEqual([]);
  });

  test("still masks what is not a secret's name", async () => {
    const { value, secrets } = await redact({
      schema,
      input: { config: { secretEnv: { HOME_DIR: "hunter2 prod!" } } },
    });
    expect(JSON.stringify(value)).not.toContain("hunter2");
    expect(secrets).toEqual(["hunter2 prod!"]);
  });
});

describe("maskedValueIssues", () => {
  test("names every field that holds the mask", () => {
    const issues = maskedValueIssues({
      config: { password: "[REDACTED]", headers: [{ value: "Bearer [REDACTED]" }] },
    });
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "config.password",
      "config.headers.0.value",
    ]);
  });

  test("also when it stands around a reference", () => {
    const refused = (value: string) => maskedValueIssues({ value }).length > 0;
    expect(refused("[REDACTED]${{ secrets.DB }}")).toBe(true);
    expect(refused("Bearer [REDACTED]${{ secrets.A }}[REDACTED]${{ secrets.B }}")).toBe(true);
    expect(refused("Bearer ${{ secrets.DB }}")).toBe(false);
  });

  test("leaves a text that only mentions the mask alone", () => {
    expect(maskedValueIssues({ note: "The log says [REDACTED] here." })).toEqual([]);
  });
});

describe("redactToolCallInputs", () => {
  test("masks the call's arguments and every place the turn repeats them", async () => {
    const { messages, secrets } = await redactToolCallInputs({
      messages: [
        {
          role: "assistant",
          content: [
            { type: "text", text: "Storing hunter2-prod." },
            {
              type: "tool-call",
              toolCallId: "c1",
              toolName: "secrets_setSecret",
              input: { name: "PROD_DB", value: "hunter2-prod" },
            },
          ],
        },
        { role: "tool", content: [{ type: "tool-result", toolCallId: "c1", output: "ok" }] },
      ],
      schemaOf: (name) => (name === "secrets_setSecret" ? SetSecret : undefined),
      redactInput: redact,
    });
    expect(JSON.stringify(messages)).not.toContain("hunter2");
    expect(JSON.stringify(messages)).toContain("PROD_DB");
    expect(maskSecretValues({ value: "I set hunter2-prod", secrets })).not.toContain("hunter2");
  });
});
