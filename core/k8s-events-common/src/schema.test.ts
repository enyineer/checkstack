import { describe, expect, it } from "bun:test";
import {
  K8S_EVENTS_NAMESPACE_MAX_CHARS,
  K8S_EVENTS_SELECTOR_MAX_CHARS,
  k8sEventsConfigSchema,
} from "./schema";

const base = { apiServerUrl: "https://k8s.example:6443", bearerToken: "t" };

describe("k8sEventsConfigSchema limits", () => {
  it("accepts a minimal config and applies defaults", () => {
    const parsed = k8sEventsConfigSchema.parse(base);
    expect(parsed.maxEventsPerPull).toBe(500);
  });

  it("bounds the namespace and the selectors", () => {
    expect(
      k8sEventsConfigSchema.safeParse({
        ...base,
        namespace: "n".repeat(K8S_EVENTS_NAMESPACE_MAX_CHARS + 1),
      }).success,
    ).toBe(false);
    for (const key of ["fieldSelector", "labelSelector"]) {
      expect(
        k8sEventsConfigSchema.safeParse({
          ...base,
          [key]: "a".repeat(K8S_EVENTS_SELECTOR_MAX_CHARS + 1),
        }).success,
      ).toBe(false);
    }
  });

  it("rejects a non-https API server URL", () => {
    expect(
      k8sEventsConfigSchema.safeParse({ ...base, apiServerUrl: "http://k8s" })
        .success,
    ).toBe(false);
  });
});
