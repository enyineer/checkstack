import { describe, expect, it } from "bun:test";
import { formatResponseBody, parseInputText, planTryIt, tryItEnvelope, tryItErrorEnvelope } from "./tryit.logic";

const read = {
  id: "catalog.listSystems",
  path: "/rest/catalog/v1/listSystems",
  method: "GET" as const,
  effect: "read" as const,
  userType: "public" as const,
  sideEffects: ["None. Read-only: nothing is changed."],
  inputEncoding: "query" as const,
};
const write = {
  ...read,
  id: "incident.create",
  path: "/rest/incident/v1/create",
  method: "POST" as const,
  effect: "mutate" as const,
  userType: "authenticated" as const,
  sideEffects: ["Notifies subscribers."],
  inputEncoding: "body" as const,
};
const yes = { available: true, via: "team-grant" as const, reason: "team" };
const no = { available: false, reason: "no access" };

describe("parseInputText", () => {
  it("treats empty text as no input and rejects invalid JSON", () => {
    expect(parseInputText({ text: "  " })).toEqual({ ok: true, value: undefined });
    expect(parseInputText({ text: '{"a":1}' })).toEqual({ ok: true, value: { a: 1 } });
    expect(parseInputText({ text: "{" }).ok).toBe(false);
  });
});

describe("planTryIt", () => {
  it("sends a read immediately with a bracket-notation query string", () => {
    const plan = planTryIt({ endpoint: read, availability: yes, inputText: '{"filter":{"a":"b c"},"limit":5}' });
    expect(plan.canSend).toBe(true);
    expect(plan.requiresConfirmation).toBe(false);
    expect(plan.request?.url).toBe("/rest/catalog/v1/listSystems?filter[a]=b%20c&limit=5");
    expect(plan.request?.init.credentials).toBe("same-origin");
  });
  it("requires an explicit confirmation naming the side effects for a write", () => {
    const plan = planTryIt({ endpoint: write, availability: yes, inputText: '{"title":"x"}' });
    expect(plan.canSend).toBe(true);
    expect(plan.requiresConfirmation).toBe(true);
    expect(plan.confirmation?.message).toContain("Notifies subscribers.");
    expect(plan.confirmation?.variant).toBe("warning");
    expect(plan.request?.init.body).toBe('{"title":"x"}');
  });
  it("warns harder for a destructive call", () => {
    const plan = planTryIt({ endpoint: { ...write, effect: "destructive" }, availability: yes, inputText: "{}" });
    expect(plan.confirmation?.variant).toBe("danger");
    expect(plan.confirmation?.message).toContain("irreversibly");
  });
  it("blocks when the caller's own access says no (global or team)", () => {
    const plan = planTryIt({ endpoint: write, availability: no, inputText: "{}" });
    expect(plan.canSend).toBe(false);
    expect(plan.blockedReason).toBe("no access");
    expect(plan.request).toBeUndefined();
  });
  it("blocks backend-only endpoints and invalid input", () => {
    expect(planTryIt({ endpoint: { ...read, userType: "service" as never }, availability: yes, inputText: "" }).canSend).toBe(false);
    const bad = planTryIt({ endpoint: read, availability: yes, inputText: "{" });
    expect(bad.canSend).toBe(false);
    expect(bad.blockedReason).toContain("Fix the input");
  });
});

describe("formatResponseBody", () => {
  it("pretty-prints JSON and truncates long bodies", () => {
    expect(formatResponseBody({ text: '{"a":1}' }).body).toBe('{\n  "a": 1\n}');
    const long = formatResponseBody({ text: "x".repeat(50), max: 10 });
    expect(long.truncated).toBe(true);
    expect(long.body.length).toBeLessThan(20);
  });
});

describe("tryItEnvelope", () => {
  it("passes a 2xx with the body and headers as sections", () => {
    const envelope = tryItEnvelope({
      status: 200,
      statusText: "OK",
      durationMs: 12,
      contentType: "application/json",
      text: '{"a":1}',
      headers: [["content-type", "application/json"]],
    });
    expect(envelope.verdict).toBe("passed");
    expect(envelope.summary).toBe("HTTP 200 OK");
    expect(envelope.sections[0]).toMatchObject({ kind: "body", contentType: "application/json", byteLength: 7 });
    expect(envelope.sections[1]).toMatchObject({ kind: "headers", entries: [["content-type", "application/json"]] });
  });

  it("fails a 4xx and reports a request that never completed as a transport failure", () => {
    expect(tryItEnvelope({ status: 403, durationMs: 1, text: "", headers: [] }).verdict).toBe("failed");
    expect(tryItErrorEnvelope({ message: "Failed to fetch" })).toEqual({
      verdict: "transportFailure",
      summary: "Failed to fetch",
      sections: [],
    });
  });
});
