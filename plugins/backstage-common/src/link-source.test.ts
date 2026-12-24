import { describe, expect, it } from "bun:test";

import {
  describeLinkSource,
  isAllowedLinkLocation,
  isAllowedLinkSourceUrl,
  linkLocationSchema,
} from "./link-source";

describe("describeLinkSource", () => {
  it("names the file in its repository on GitHub, with the link", () => {
    expect(
      describeLinkSource({
        location: "url:https://github.com/acme/payments/catalog-info.yaml",
      }),
    ).toEqual({
      text: "catalog-info.yaml in acme/payments",
      href: "https://github.com/acme/payments/catalog-info.yaml",
    });
  });

  it("skips the blob/branch path of a GitHub file link", () => {
    expect(
      describeLinkSource({
        location:
          "url:https://github.com/acme/payments/blob/main/catalog-info.yaml",
      }).text,
    ).toBe("catalog-info.yaml in acme/payments");
  });

  it("handles a nested GitLab project and its /-/ file marker", () => {
    expect(
      describeLinkSource({
        location:
          "url:https://gitlab.com/acme/platform/payments/-/blob/main/catalog-info.yaml",
      }).text,
    ).toBe("catalog-info.yaml in acme/platform/payments");
  });

  it("falls back to the host for an unknown host", () => {
    expect(
      describeLinkSource({
        location: "url:https://catalog.example.com/entities/payments.yaml",
      }),
    ).toEqual({
      text: "payments.yaml at catalog.example.com",
      href: "https://catalog.example.com/entities/payments.yaml",
    });
  });

  it("names a file location in its directory", () => {
    expect(describeLinkSource({ location: "file:catalog/payments.yaml" })).toEqual({
      text: "payments.yaml in catalog",
    });
  });

  it("maps a known pseudo-location to words", () => {
    expect(describeLinkSource({ location: "review:accepted" })).toEqual({
      text: "Accepted suggestion",
    });
    expect(describeLinkSource({ location: "import:backstage" })).toEqual({
      text: "Backstage import",
    });
  });

  it("never hides an unknown location", () => {
    expect(describeLinkSource({ location: "github:acme/payments" })).toEqual({
      text: "github:acme/payments",
    });
  });

  it("never builds an href for a javascript: or data: location", () => {
    expect(describeLinkSource({ location: "url:javascript:alert(1)" }).href).toBeUndefined();
    expect(
      describeLinkSource({ location: "url:data:text/html,<script>alert(1)</script>" }).href,
    ).toBeUndefined();
  });
});

describe("link location scheme allow-list", () => {
  it("rejects a url: location with a non-http(s)/mailto scheme", () => {
    expect(isAllowedLinkLocation({ location: "url:javascript:alert(1)" })).toBe(false);
    expect(isAllowedLinkLocation({ location: "url:data:text/html,x" })).toBe(false);
    expect(linkLocationSchema.safeParse("url:javascript:alert(1)").success).toBe(false);
  });

  it("accepts an http(s)/mailto url: location and a file:/pseudo one", () => {
    expect(isAllowedLinkLocation({ location: "url:https://github.com/a/b/c.yaml" })).toBe(true);
    expect(isAllowedLinkLocation({ location: "url:mailto:team@acme.dev" })).toBe(true);
    expect(isAllowedLinkLocation({ location: "file:catalog/payments.yaml" })).toBe(true);
    expect(isAllowedLinkLocation({ location: "review:accepted" })).toBe(true);
    expect(linkLocationSchema.safeParse("url:https://github.com/a/b/c.yaml").success).toBe(true);
  });

  it("guards a rendered source URL with the same allow-list", () => {
    expect(isAllowedLinkSourceUrl({ url: "javascript:alert(1)" })).toBe(false);
    expect(isAllowedLinkSourceUrl({ url: "https://github.com/a/b/c.yaml" })).toBe(true);
  });
});
