import { describe, expect, it } from "bun:test";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { applyCurlToStep, importCurl, looksLikeCurl } from "./curl.logic";

const base = (patch: Partial<RequestStep> & Pick<RequestStep, "id">): RequestStep => ({
  type: "request",
  name: patch.id,
  method: "GET",
  url: "",
  ...patch,
});

describe("looksLikeCurl", () => {
  it("recognizes a pasted command, with a prompt or leading space", () => {
    expect(looksLikeCurl({ text: "curl https://x.test" })).toBe(true);
    expect(looksLikeCurl({ text: "  $ curl -X POST https://x.test" })).toBe(true);
    expect(looksLikeCurl({ text: "CURL\nhttps://x.test" })).toBe(true);
  });

  it("does not take a URL or a template for a command", () => {
    expect(looksLikeCurl({ text: "https://curl.se/docs" })).toBe(false);
    expect(looksLikeCurl({ text: "curling.example" })).toBe(false);
    expect(looksLikeCurl({ text: "" })).toBe(false);
  });
});

describe("importCurl", () => {
  it("builds a step with a readable id that is unique in the flow", () => {
    const first = importCurl({ command: "curl -X POST https://x.test/login -d 'a=1'", steps: [] });
    if (!first.ok) throw new Error(first.error);
    expect(first.step).toMatchObject({ method: "POST", url: "https://x.test/login", name: "POST /login", id: "post_login" });
    const second = importCurl({ command: "curl -X POST https://x.test/login", steps: [first.step] });
    if (!second.ok) throw new Error(second.error);
    expect(second.step.id).toBe("post_login_2");
  });

  it("returns the warnings of options it cannot import", () => {
    const result = importCurl({ command: "curl -k https://x.test", steps: [] });
    expect(result.ok && result.warnings.length > 0).toBe(true);
  });

  it("returns the parse error", () => {
    const result = importCurl({ command: "curl 'oops", steps: [] });
    expect(result).toEqual({ ok: false, error: "Unterminated single quote." });
  });
});

describe("applyCurlToStep", () => {
  const imported = (): RequestStep => {
    const result = importCurl({
      command: `curl -X POST https://x.test/login -H 'Content-Type: application/json' -d '{"a":1}'`,
      steps: [],
    });
    if (!result.ok) throw new Error(result.error);
    return result.step;
  };

  it("replaces the request and keeps extracts, rules and delay", () => {
    const steps = [
      base({
        id: "mine",
        name: "My step",
        url: "https://old.test",
        headers: [{ name: "X", value: "1" }],
        extract: [{ from: "jsonPath", expression: "$.t", variable: "token" }],
        assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
        delayBeforeMs: 500,
      }),
    ];
    const [next] = applyCurlToStep({ steps, index: 0, imported: imported() });
    expect(next).toMatchObject({
      id: "mine",
      name: "My step",
      method: "POST",
      url: "https://x.test/login",
      body: '{"a":1}',
      delayBeforeMs: 500,
    });
    expect(next?.headers).toEqual([{ name: "Content-Type", value: "application/json" }]);
    expect(next?.extract).toHaveLength(1);
    expect(next?.assertions).toHaveLength(1);
  });

  it("a step still called New request takes the imported name and id", () => {
    const steps = [base({ id: "new_request", name: "New request" }), base({ id: "post_login", name: "x" })];
    const next = applyCurlToStep({ steps, index: 0, imported: imported() });
    expect(next[0]).toMatchObject({ name: "POST /login", id: "post_login_2" });
  });
});
