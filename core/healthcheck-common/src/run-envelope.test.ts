import { describe, expect, it } from "bun:test";
import { ResultEnvelopeSchema } from "@checkstack/common";
import { runToResultEnvelope } from "./run-envelope";

const contract = {
  assertable: [
    { field: "statusCode", label: "Status code", symptom: "had an unexpected value", kind: "number" as const },
    { field: "body", label: "Response body", symptom: "had an unexpected value", kind: "json" as const },
  ],
  defaults: [],
};

describe("runToResultEnvelope", () => {
  it("builds a degraded run with rules located in the captured body", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "degraded",
        latencyMs: 120,
        message: "Degraded: $.status should be \"ok\", but was \"slow\"",
        metadata: {
          connected: true,
          timings: { dnsMs: 3, waitMs: 90 },
          collectors: {
            e1: {
              _collectorId: "healthcheck-http.request",
              statusCode: 200,
              _assertions: [
                {
                  key: "k",
                  field: "body",
                  jsonPath: "$.status",
                  operator: "equals",
                  value: "ok",
                  passed: false,
                  actual: '"slow"',
                  ruleId: "r1",
                  state: "fail",
                  severity: "degraded",
                  actualPath: "$.status",
                },
              ],
              _verdict: { verdict: "degraded", decidedBy: ["r1"], groups: [] },
            },
          },
        },
      },
      collectors: [{ entryId: "e1", label: "HTTP request", contract }],
      captures: {
        e1: { sections: [{ kind: "body", field: "body", text: '{"status":"slow"}', byteLength: 17 }] },
      },
    });
    expect(ResultEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.verdict).toBe("degraded");
    expect(envelope.decidedBy).toEqual(["r1"]);
    expect(envelope.rules?.[0]?.location).toEqual({ sectionId: "e1:body", path: "$.status" });
    expect(envelope.sections.map((section) => section.id)).toEqual(["e1", "e1:body"]);
    expect(envelope.timings?.phases.map((phase) => phase.id)).toEqual(["dnsMs", "waitMs"]);
    expect(envelope.assertable?.find((field) => field.field === "body")?.sectionId).toBe("e1:body");
  });

  it("restores the value's type and carries unit and match for the rule sentence", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        metadata: {
          collectors: {
            e1: {
              statusCode: 500,
              _assertions: [
                { key: "a", field: "statusCode", operator: "lessThan", value: "400", valueType: "number", passed: false, state: "fail" },
                { key: "b", field: "body", jsonPath: "$.items[*].ok", operator: "isTrue", match: "any", passed: true, state: "pass" },
                { key: "c", field: "timeMs", operator: "lessThan", value: "60", passed: true, state: "pass" },
              ],
            },
          },
        },
      },
      collectors: [
        {
          entryId: "e1",
          label: "HTTP request",
          contract: {
            ...contract,
            assertable: [...contract.assertable, { field: "timeMs", label: "Time", symptom: "had an unexpected value", kind: "duration" as const, unit: "ms" }],
          },
        },
      ],
    });
    expect(ResultEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.rules?.[0]?.value).toBe(400);
    expect(envelope.rules?.[1]?.match).toBe("any");
    // Recorded before valueType existed: the text stays.
    expect(envelope.rules?.[2]).toMatchObject({ value: "60", unit: "ms" });
  });

  it("marks a transport failure with its stage", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        latencyMs: 5,
        message: "getaddrinfo ENOTFOUND x",
        metadata: { connected: false, transport: { stage: "dns", timedOut: false, message: "ENOTFOUND" } },
      },
    });
    expect(envelope.verdict).toBe("transportFailure");
    expect(envelope.stage?.steps[0]).toMatchObject({ id: "dns", status: "failed" });
  });

  it("a stored run whose check item got no result could not complete, as in the run list", () => {
    const run = {
      status: "unhealthy",
      latencyMs: 2,
      metadata: { connected: true, collectors: { e1: { _collectorError: "connection refused" } } },
    };
    expect(runToResultEnvelope({ run }).verdict).toBe("transportFailure");
    // A test grades its other items again, so it stays a failed one.
    expect(runToResultEnvelope({ run, valuesAsReceived: true }).verdict).toBe("failed");
  });

  it("reads pre-v2 outcomes and legacy runs", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        latencyMs: 1,
        message: "Check failed: Assertion failed: statusCode equals 200",
        metadata: {
          connected: true,
          collectors: {
            e1: {
              statusCode: 404,
              _assertionFailed: "statusCode equals 200",
              _assertions: [{ key: "k", field: "statusCode", operator: "equals", value: "200", passed: false, actual: "404" }],
            },
          },
        },
      },
    });
    expect(envelope.verdict).toBe("failed");
    expect(envelope.rules?.[0]).toMatchObject({ ruleId: "e1#0", state: "fail", location: { sectionId: "e1", path: "$.statusCode" } });
    expect(envelope.decidedBy).toEqual(["e1#0"]);
  });
});

describe("runToResultEnvelope with image captures", () => {
  it("carries a screenshot as a binary body section a viewer can offer", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        metadata: { connected: true, collectors: { e1: { _collectorId: "healthcheck-browser.flow", passed: false } } },
      },
      captures: {
        e1: {
          sections: [
            {
              kind: "image",
              field: "screenshots",
              label: "3. Click Sign in",
              mimeType: "image/jpeg",
              base64: "QUJD",
              byteLength: 3,
              width: 10,
              height: 10,
            },
          ],
        },
      },
    });
    expect(ResultEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(envelope.sections).toContainEqual(
      expect.objectContaining({
        kind: "body",
        binary: true,
        contentType: "image/jpeg",
        text: "QUJD",
        byteLength: 3,
        label: expect.stringContaining("3. Click Sign in"),
      }),
    );
  });

  it("carries an omitted screenshot as a placeholder body section that says why", () => {
    const envelope = runToResultEnvelope({
      run: {
        status: "healthy",
        metadata: { connected: true, collectors: { e1: { _collectorId: "healthcheck-browser.flow", passed: true } } },
      },
      captures: {
        e1: {
          sections: [
            { kind: "image", field: "screenshots", label: "1. Open", mimeType: "image/jpeg", base64: "QUJD", byteLength: 3, width: 10, height: 10 },
            { kind: "imageOmitted", field: "screenshots", label: "2. Click", reason: "too-large", message: "larger than the 180 KB limit" },
          ],
        },
      },
    });
    expect(ResultEnvelopeSchema.safeParse(envelope).success).toBe(true);
    const bodies = envelope.sections.filter((section) => section.kind === "body");
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toMatchObject({
      binary: true,
      contentType: "image/jpeg",
      text: "",
      byteLength: 0,
      omitted: "No screenshot: larger than the 180 KB limit",
      label: expect.stringContaining("2. Click"),
    });
    expect(new Set(bodies.map((section) => section.id)).size).toBe(2);
  });

  it("stays a valid envelope for a long caption and a long entry id (ids are capped at 100)", () => {
    const entryId = "4cb5fa7f-d8ed-41b8-bd23-5d830245fb4e";
    const caption = `12. Type 'monitor@example.com' into field labeled '${"x".repeat(160)}'`;
    const envelope = runToResultEnvelope({
      run: {
        status: "healthy",
        metadata: { connected: true, collectors: { [entryId]: { _collectorId: "healthcheck-browser.flow", passed: true } } },
      },
      captures: {
        [entryId]: {
          sections: [1, 2].map(() => ({
            kind: "image" as const,
            field: "screenshots",
            label: caption,
            mimeType: "image/jpeg" as const,
            base64: "QUJD",
            byteLength: 3,
            width: 10,
            height: 10,
          })),
        },
      },
    });
    expect(ResultEnvelopeSchema.safeParse(envelope).success).toBe(true);
    const ids = envelope.sections.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives two equal check items titles of their own, and says what they are called (LATE-16)", () => {
    const info = (entryId: string, order: number) => ({
      entryId,
      order,
      label: "HTTP request",
      instanceLabel: "GET https://example.com/health",
      instanceNoun: { singular: "request", plural: "requests" },
    });
    const envelope = runToResultEnvelope({
      run: {
        status: "unhealthy",
        metadata: {
          connected: true,
          collectors: {
            a: { _collectorId: "http.request", _collectorError: "connection refused" },
            b: { _collectorId: "http.request", _collectorError: "connection refused" },
          },
        },
      },
      collectors: [info("a", 0), info("b", 1)],
    });
    expect(envelope.itemErrors?.map(({ itemLabel }) => itemLabel)).toEqual([
      "GET https://example.com/health #1",
      "GET https://example.com/health #2",
    ]);
    expect(envelope.itemErrors?.map(({ itemNoun }) => itemNoun)).toEqual(["requests", "requests"]);
    expect(envelope.itemCount).toBe(2);
  });
});
