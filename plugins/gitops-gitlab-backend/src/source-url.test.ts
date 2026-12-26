import { describe, expect, test } from "bun:test";
import { deriveGitLabSourceUrl } from "./source-url";

describe("deriveGitLabSourceUrl", () => {
  test("public gitlab.com", () => {
    expect(
      deriveGitLabSourceUrl({
        baseUrl: null,
        repository: "acme/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBe(
      "https://gitlab.com/acme/checkstack/-/blob/HEAD/catalog/system.yaml",
    );
  });

  test("self-hosted gitlab baseUrl strips /api/v4", () => {
    expect(
      deriveGitLabSourceUrl({
        baseUrl: "https://gitlab.example.com/api/v4",
        repository: "team/sub/checkstack",
        filePath: "catalog/system.yaml",
      }),
    ).toBe(
      "https://gitlab.example.com/team/sub/checkstack/-/blob/HEAD/catalog/system.yaml",
    );
  });

  test("nested gitlab namespaces preserved", () => {
    expect(
      deriveGitLabSourceUrl({
        baseUrl: null,
        repository: "group/sub/project",
        filePath: "a/b.yaml",
      }),
    ).toBe("https://gitlab.com/group/sub/project/-/blob/HEAD/a/b.yaml");
  });

  test("returns null for unknown self-hosted baseUrl and traversal", () => {
    expect(
      deriveGitLabSourceUrl({
        baseUrl: "https://gitlab.example.com/some/weird/path",
        repository: "acme/checkstack",
        filePath: "x.yaml",
      }),
    ).toBeNull();
    expect(
      deriveGitLabSourceUrl({
        baseUrl: null,
        repository: "a/b",
        filePath: "../x",
      }),
    ).toBeNull();
  });
});
