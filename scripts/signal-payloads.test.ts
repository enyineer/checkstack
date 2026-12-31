import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { loadSignals } from "./persisted-ids-signals";

/**
 * Guard: a broadcast reaches every signed-in browser, also of people who may
 * not see the object. Its payload names objects by id and never carries their
 * names, texts, statuses or measured values; a page reads those through the API.
 */

/** Payload fields that hold a name, a text, a status or a measured value. */
const CONTENT_FIELD =
  /(name|title|body|text|message|error|label|region|url|latency\w*|mean|stdDev|value|percent|remaining|breaching|status|state)$/i;

/** Signals that carry content on purpose. */
const ALLOWED: ReadonlySet<string> = new Set([
  // Sent to its one recipient (`sendToUser`), never broadcast.
  "notification.received",
  // The npm package a browser has to load.
  "core.plugin.installed",
  "core.plugin.deregistered",
]);

const PayloadSchema = z.object({
  properties: z.record(z.string(), z.unknown()).default({}),
});

describe("signal payloads", () => {
  test("carry ids, never names, texts, statuses or values", async () => {
    const signals = await loadSignals();
    expect(signals.length).toBeGreaterThan(10);
    const offending = signals.flatMap(({ id, payloadSchema }) =>
      ALLOWED.has(id)
        ? []
        : Object.keys(
            PayloadSchema.parse(z.toJSONSchema(payloadSchema, { unrepresentable: "any" }))
              .properties,
          )
            .filter((field) => CONTENT_FIELD.test(field))
            .map((field) => `${id}: ${field}`),
    );
    expect(offending).toEqual([]);
  });
});
