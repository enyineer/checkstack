import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { secret } from "@checkstack/common";
import {
  createToolInputRedactor,
  maskSecretValues,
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
