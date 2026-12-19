import { describe, expect, test } from "bun:test";
import { deriveGitHubSourceUrl } from "./source-url";

describe("deriveGitHubSourceUrl", () => {
  test("public github.com", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "acme/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBe("https://github.com/acme/checkstack/blob/HEAD/catalog/system.yaml");
  });

  test("api.github.com baseUrl maps to public host", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: "https://api.github.com",
        repository: "acme/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBe("https://github.com/acme/checkstack/blob/HEAD/catalog/system.yaml");
  });

  test("github enterprise baseUrl strips /api/v3", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: "https://github.example.com/api/v3",
        repository: "acme/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBe(
      "https://github.example.com/acme/checkstack/blob/HEAD/catalog/system.yaml",
    );
  });

  test("encodes spaces and special characters in path segments", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "acme/checkstack",
        filePath: "catalog/my system.yaml",
      }),
    ).toBe(
      "https://github.com/acme/checkstack/blob/HEAD/catalog/my%20system.yaml",
    );
  });

  test("strips leading slashes from filePath", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "acme/checkstack",
        filePath: "/catalog/system.yaml",
      }),
    ).toBe("https://github.com/acme/checkstack/blob/HEAD/catalog/system.yaml");
  });

  test("returns null for unknown self-hosted baseUrl", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: "https://github.example.com/some/weird/path",
        repository: "acme/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBeNull();
  });

  test("returns null for traversal attempts", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "acme/checkstack",
        filePath: "../etc/passwd",
      }),
    ).toBeNull();
  });

  test("returns null for empty inputs", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "",
        filePath: "x.yaml",
      }),
    ).toBeNull();
    expect(
      deriveGitHubSourceUrl({
        baseUrl: null,
        repository: "a/b",
        filePath: "",
      }),
    ).toBeNull();
  });

  test("returns null for malformed baseUrl", () => {
    expect(
      deriveGitHubSourceUrl({
        baseUrl: "not a url",
        repository: "acme/checkstack",
        filePath: "x.yaml",
      }),
    ).toBeNull();
  });
});
