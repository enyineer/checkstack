import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { configString, secret, SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import { keptSecretsAtNewDestination } from "./kept-secret-destination";

const server = z.object({
  host: configString({ "x-destination": true }),
  password: secret().optional(),
});

/** A webhook whose address is itself a secret, next to a second secret. */
const webhook = z.object({
  url: secret({ "x-destination": true }),
  signingSecret: secret().optional(),
});

describe("keptSecretsAtNewDestination", () => {
  const stored = { host: "a.example", password: "pw" };

  it("reports a secret kept while the address changes", async () => {
    for (const incoming of [{ host: "b.example" }, { host: "b.example", password: "" }]) {
      expect(await keptSecretsAtNewDestination({ schema: server, stored, incoming })).toEqual([
        "password",
      ]);
    }
  });

  it("accepts an unchanged address, a typed secret, a removed one and a first save", async () => {
    const cases = [
      { stored, incoming: { host: "a.example" } },
      { stored, incoming: { host: "b.example", password: "pw" } },
      { stored, incoming: { host: "b.example", password: SECRET_CLEAR_SENTINEL } },
      { stored: undefined, incoming: { host: "b.example" } },
    ];
    for (const { stored: saved, incoming } of cases) {
      expect(
        await keptSecretsAtNewDestination({ schema: server, stored: saved, incoming }),
      ).toEqual([]);
    }
  });

  it("treats a kept reference like a kept secret", async () => {
    const referenced = { host: "a.example", password: "${{ secrets.DB }}" };
    expect(
      await keptSecretsAtNewDestination({
        schema: server,
        stored: referenced,
        incoming: { ...referenced, host: "b.example" },
      }),
    ).toEqual(["password"]);
  });

  it("asks for the other secrets when a secret address is replaced", async () => {
    const saved = { url: "https://a.example/hook", signingSecret: "sig" };
    expect(
      await keptSecretsAtNewDestination({
        schema: webhook,
        stored: saved,
        incoming: { url: "https://b.example/hook" },
      }),
    ).toEqual(["signingSecret"]);
    expect(
      await keptSecretsAtNewDestination({ schema: webhook, stored: saved, incoming: { url: "" } }),
    ).toEqual([]);
  });
});
