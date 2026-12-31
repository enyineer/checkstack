import { describe, expect, it } from "bun:test";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import {
  describeSecretEnv,
  envNameForSecret,
  envReference,
  insertAtCaret,
  mapSecret,
  pruneSecretEnv,
  referencedEnvNames,
  secretNameOf,
} from "./secrets.logic";

const step = (patch: Partial<RequestStep>): RequestStep => ({
  type: "request",
  id: "s",
  name: "s",
  method: "GET",
  url: "https://x.test",
  ...patch,
});

describe("envNameForSecret", () => {
  it("upper-cases and replaces characters an env name cannot hold", () => {
    expect(envNameForSecret({ secretName: "api_password" })).toBe("API_PASSWORD");
    expect(envNameForSecret({ secretName: "prod-api.key" })).toBe("PROD_API_KEY");
    expect(envNameForSecret({ secretName: "1password" })).toBe("S_1PASSWORD");
  });
});

describe("mapSecret", () => {
  it("adds a new mapping with the canonical template", () => {
    const { secretEnv, envName } = mapSecret({ secretEnv: undefined, secretName: "api_password" });
    expect(envName).toBe("API_PASSWORD");
    expect(secretEnv).toEqual({ API_PASSWORD: "${{ secrets.api_password }}" });
    expect(envReference({ envName })).toBe("${{ env.API_PASSWORD }}");
  });

  it("reuses the name a secret is already mapped to, bare name or template", () => {
    expect(
      mapSecret({ secretEnv: { PW: "${{ secrets.api_password }}" }, secretName: "api_password" }).envName,
    ).toBe("PW");
    expect(mapSecret({ secretEnv: { PW: "api_password" }, secretName: "api_password" }).envName).toBe("PW");
  });

  it("does not take a name another secret already has", () => {
    const first = mapSecret({ secretEnv: { API_PASSWORD: "${{ secrets.other }}" }, secretName: "api_password" });
    expect(first.envName).toBe("API_PASSWORD_2");
    expect(first.secretEnv).toEqual({
      API_PASSWORD: "${{ secrets.other }}",
      API_PASSWORD_2: "${{ secrets.api_password }}",
    });
  });

  it("keeps the mapping it was given untouched", () => {
    const given = { A: "${{ secrets.a }}" };
    mapSecret({ secretEnv: given, secretName: "b" });
    expect(given).toEqual({ A: "${{ secrets.a }}" });
  });
});

describe("secretNameOf", () => {
  it("reads a template, a bare name or nothing", () => {
    expect(secretNameOf({ value: "${{ secrets.api_password }}" })).toBe("api_password");
    expect(secretNameOf({ value: "api_password" })).toBe("api_password");
    expect(secretNameOf({ value: "x ${{ secrets.a }} y" })).toBeUndefined();
  });
});

describe("referencedEnvNames and pruneSecretEnv", () => {
  const withKey = step({
    url: "https://x.test/${{ env.KEY }}",
    headers: [{ name: "Authorization", value: "Bearer ${{ env.TOKEN }}" }],
    body: '{"p":"${{ env.PW }}"}',
  });

  it("finds env references in the URL, the headers and the body", () => {
    expect([...referencedEnvNames({ steps: [withKey] })].sort()).toEqual(["KEY", "PW", "TOKEN"]);
  });

  it("removes a mapping the steps stopped using, and nothing else", () => {
    const secretEnv = { KEY: "${{ secrets.k }}", TOKEN: "${{ secrets.t }}", PW: "${{ secrets.p }}", EXTRA: "${{ secrets.e }}" };
    const after = step({ url: "https://x.test/${{ env.KEY }}" });
    expect(pruneSecretEnv({ before: [withKey], after: [after], secretEnv })).toEqual({
      KEY: "${{ secrets.k }}",
      EXTRA: "${{ secrets.e }}",
    });
  });

  it("returns undefined when nothing is left, so the field is cleared", () => {
    expect(
      pruneSecretEnv({
        before: [step({ url: "https://x.test/${{ env.KEY }}" })],
        after: [step({})],
        secretEnv: { KEY: "${{ secrets.k }}" },
      }),
    ).toBeUndefined();
  });

  it("keeps a mapping that was not referenced before (just added by a pick)", () => {
    expect(
      pruneSecretEnv({ before: [step({})], after: [step({})], secretEnv: { NEW: "${{ secrets.n }}" } }),
    ).toEqual({ NEW: "${{ secrets.n }}" });
  });
});

describe("describeSecretEnv", () => {
  it("shows each mapping with its secret and whether a step uses it", () => {
    expect(
      describeSecretEnv({
        secretEnv: { A: "${{ secrets.a }}", B: "${{ secrets.b }}" },
        steps: [step({ url: "https://x.test/${{ env.A }}" })],
      }),
    ).toEqual([
      { envName: "A", secretName: "a", used: true },
      { envName: "B", secretName: "b", used: false },
    ]);
  });
});

describe("insertAtCaret", () => {
  it("splices at the caret, replacing a selection", () => {
    expect(insertAtCaret({ text: "ab", insert: "X", selectionStart: 1 })).toEqual({ text: "aXb", caret: 2 });
    expect(insertAtCaret({ text: "abcd", insert: "X", selectionStart: 1, selectionEnd: 3 })).toEqual({
      text: "aXd",
      caret: 2,
    });
  });

  it("appends without a caret", () => {
    expect(insertAtCaret({ text: "Bearer ", insert: "${{ env.T }}" })).toEqual({
      text: "Bearer ${{ env.T }}",
      caret: 19,
    });
  });
});
