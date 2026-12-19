import { describe, it, expect } from "bun:test";
import {
  entityEnvelopeSchema,
  CHECKSTACK_API_VERSION,
  CHECKSTACK_API_VERSION_ALIASES,
  normalizeApiVersion,
  isKnownApiVersion,
} from "./entity-envelope";

describe("apiVersion alias", () => {
  it("is the stable v1 spelling, not the alpha one", () => {
    expect(CHECKSTACK_API_VERSION).toBe("checkstack.io/v1");
    expect(CHECKSTACK_API_VERSION_ALIASES).toContain("checkstack.io/v1alpha1");
    expect(CHECKSTACK_API_VERSION_ALIASES).not.toContain(CHECKSTACK_API_VERSION);
  });

  it("normalizes the alias to the current version and leaves others alone", () => {
    expect(normalizeApiVersion("checkstack.io/v1alpha1")).toBe(
      CHECKSTACK_API_VERSION,
    );
    expect(normalizeApiVersion(CHECKSTACK_API_VERSION)).toBe(
      CHECKSTACK_API_VERSION,
    );
    expect(normalizeApiVersion("checkstack.io/v2")).toBe("checkstack.io/v2");
  });

  it("knows the current version and its aliases, and rejects the rest", () => {
    expect(isKnownApiVersion(CHECKSTACK_API_VERSION)).toBe(true);
    expect(isKnownApiVersion("checkstack.io/v1alpha1")).toBe(true);
    expect(isKnownApiVersion("checkstack.io/v2")).toBe(false);
    expect(isKnownApiVersion("other.io/v1")).toBe(false);
  });

  it("accepts a document written with the alias", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: "checkstack.io/v1alpha1",
      kind: "System",
      metadata: { name: "payment-service" },
      spec: {},
    });
    expect(result.success).toBe(true);
  });
});

describe("entityEnvelopeSchema", () => {
  it("accepts a valid entity envelope", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      metadata: {
        name: "payment-service",
        title: "Payment Service",
        description: "Handles payments",
        labels: { team: "platform" },
        annotations: { "pagerduty.com/service-id": "PD123" },
        tags: ["production"],
      },
      spec: { description: "test" },
    });
    expect(result.success).toBe(true);
  });

  it("accepts a minimal entity envelope (only required fields)", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      metadata: { name: "my-system" },
    });
    expect(result.success).toBe(true);
  });

  it("rejects metadata.name with uppercase characters", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      metadata: { name: "MySystem" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects metadata.name exceeding 63 characters", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      metadata: { name: "a".repeat(64) },
    });
    expect(result.success).toBe(false);
  });

  it("rejects metadata.name starting with a hyphen", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "System",
      metadata: { name: "-invalid" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing apiVersion", () => {
    const result = entityEnvelopeSchema.safeParse({
      kind: "System",
      metadata: { name: "test" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid apiVersion format", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: "invalid",
      kind: "System",
      metadata: { name: "test" },
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty kind", () => {
    const result = entityEnvelopeSchema.safeParse({
      apiVersion: CHECKSTACK_API_VERSION,
      kind: "",
      metadata: { name: "test" },
    });
    expect(result.success).toBe(false);
  });
});
