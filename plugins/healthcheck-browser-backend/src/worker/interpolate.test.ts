import { describe, expect, it } from "bun:test";
import {
  MissingSecretError,
  interpolate,
  interpolateStep,
  maskSecretValues,
  secretNamesIn,
} from "./interpolate";
import { isBlockedHost, normalizeBlockEntry } from "./domain-block";

const scope = {
  secrets: { APP_PASSWORD: "s3cr3t!" },
  variables: { grab: { value: "42", result: "ok" } },
};

describe("interpolate", () => {
  it("resolves secrets and step variables", () => {
    expect(
      interpolate({
        text: "pw=${{ env.APP_PASSWORD }} n=${{ steps.grab.value }}",
        scope,
      }),
    ).toBe("pw=s3cr3t! n=42");
  });

  it("a missing secret is an error, never an empty string", () => {
    expect(() => interpolate({ text: "${{ env.NOPE }}", scope })).toThrow(
      MissingSecretError,
    );
  });

  it("an unset step variable resolves to empty", () => {
    expect(interpolate({ text: "[${{ steps.grab.other }}]", scope })).toBe("[]");
  });

  it("interpolates nested step strings but not id, type, name or script code", () => {
    const step = interpolateStep({
      step: {
        id: "fill_pw",
        type: "fill",
        name: "${{ env.APP_PASSWORD }}",
        target: { label: "Order ${{ steps.grab.value }}" },
        value: "${{ env.APP_PASSWORD }}",
        code: "return '${{ env.APP_PASSWORD }}'",
      },
      scope,
    });
    expect(step.value).toBe("s3cr3t!");
    expect(step.target.label).toBe("Order 42");
    expect(step.name).toBe("${{ env.APP_PASSWORD }}");
    expect(step.code).toContain("${{ env.APP_PASSWORD }}");
  });

  it("lists the secret names a text uses", () => {
    expect(
      secretNamesIn({ text: "${{ env.A }} ${{env.B_2}} ${{ steps.x.y }}" }),
    ).toEqual(["A", "B_2"]);
  });
});

describe("maskSecretValues", () => {
  it("masks every occurrence, longest secret first", () => {
    expect(
      maskSecretValues({
        text: "abc abcdef abc",
        values: ["abc", "abcdef"],
      }),
    ).toBe("•••••• •••••• ••••••");
  });
});

describe("domain blocklist", () => {
  it("matches the host and its subdomains by whole labels only", () => {
    const blocked = ["google-analytics.com"];
    expect(isBlockedHost({ hostname: "google-analytics.com", blocked })).toBe(true);
    expect(isBlockedHost({ hostname: "www.google-analytics.com", blocked })).toBe(true);
    expect(isBlockedHost({ hostname: "evilgoogle-analytics.com", blocked })).toBe(false);
    expect(isBlockedHost({ hostname: "google-analytics.com.evil.test", blocked })).toBe(false);
  });

  it("normalises wildcards, schemes, paths and ports; refuses junk", () => {
    expect(normalizeBlockEntry({ entry: "*.DoubleClick.net" })).toBe("doubleclick.net");
    expect(normalizeBlockEntry({ entry: "https://ads.example.com:8443/x" })).toBe("ads.example.com");
    expect(normalizeBlockEntry({ entry: "localhost" })).toBeUndefined();
    expect(normalizeBlockEntry({ entry: "a b.com" })).toBeUndefined();
  });
});
