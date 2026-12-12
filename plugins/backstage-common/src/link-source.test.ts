import { describe, expect, it } from "bun:test";

import { describeLinkSource } from "./link-source";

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
      text: "accepted in the review",
    });
  });

  it("never hides an unknown location", () => {
    expect(describeLinkSource({ location: "github:acme/payments" })).toEqual({
      text: "github:acme/payments",
    });
  });
});
