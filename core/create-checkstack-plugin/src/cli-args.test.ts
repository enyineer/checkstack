import { describe, it, expect } from "bun:test";
import { CLI_HELP, parseCliArgs, validateScope } from "./cli-args";

describe("parseCliArgs", () => {
  it("defaults: latest tag, git on, interactive", () => {
    const args = parseCliArgs({ argv: [] });
    expect(args.versionTag).toBe("latest");
    expect(args.git).toBe(true);
    expect(args.yes).toBe(false);
    expect(args.targetDir).toBeUndefined();
    expect(args.scope).toBeUndefined();
  });

  it("scaffolds ONE package by default and the three-package form with --packages", () => {
    expect(parseCliArgs({ argv: [] }).layout).toBe("single");
    expect(parseCliArgs({ argv: ["w", "--packages"] }).layout).toBe("packages");
  });

  it("--with-backend-api adds the contract package and implies the three-package layout", () => {
    const args = parseCliArgs({ argv: ["w", "--with-backend-api"] });
    expect(args.withBackendApi).toBe(true);
    expect(args.layout).toBe("packages");
    expect(parseCliArgs({ argv: ["w"] }).withBackendApi).toBe(false);
  });

  it("--family starts from a plugin family and excludes the layout flags", () => {
    expect(parseCliArgs({ argv: ["w"] }).family).toBeUndefined();
    const args = parseCliArgs({ argv: ["w", "--family", "storage-backend"] });
    expect(args.family).toBe("storage-backend");
    expect(args.layout).toBe("single");
    expect(() =>
      parseCliArgs({ argv: ["w", "--family", "storage-backend", "--packages"] }),
    ).toThrow("decides the packages itself");
    expect(() =>
      parseCliArgs({ argv: ["w", "--family", "storage-backend", "--with-backend-api"] }),
    ).toThrow("decides the packages itself");
  });

  it("--family rejects an unknown or missing family and lists the valid ones", () => {
    expect(() => parseCliArgs({ argv: ["w", "--family", "lambda"] })).toThrow(
      "healthcheck-strategy",
    );
    expect(() => parseCliArgs({ argv: ["w", "--family"] })).toThrow("--family");
  });

  it("captures the positional target dir", () => {
    expect(parseCliArgs({ argv: ["my-widget"] }).targetDir).toBe("my-widget");
  });

  it("parses --scope / --no-scope", () => {
    expect(parseCliArgs({ argv: ["--scope", "acme"] }).scope).toBe("acme");
    // npm writes scopes with an @, so people type it.
    expect(parseCliArgs({ argv: ["--scope", "@acme"] }).scope).toBe("acme");
    expect(parseCliArgs({ argv: ["--no-scope"] }).scope).toBe("");
  });

  it("parses --version-tag, --no-git, --yes", () => {
    const args = parseCliArgs({
      argv: ["w", "--version-tag", "next", "--no-git", "--yes"],
    });
    expect(args.versionTag).toBe("next");
    expect(args.git).toBe(false);
    expect(args.yes).toBe(true);
    expect(args.targetDir).toBe("w");
  });

  it("registry flag overrides the env fallback", () => {
    const args = parseCliArgs({
      argv: ["--registry", "http://localhost:4873"],
      env: { CHECKSTACK_SCAFFOLD_REGISTRY: "http://env:1111" },
    });
    expect(args.registry).toBe("http://localhost:4873");
  });

  it("falls back to CHECKSTACK_SCAFFOLD_REGISTRY when no flag given", () => {
    const args = parseCliArgs({
      argv: [],
      env: { CHECKSTACK_SCAFFOLD_REGISTRY: "http://env:1111" },
    });
    expect(args.registry).toBe("http://env:1111");
  });
});

describe("a wrong command line", () => {
  it("is refused, never ignored", () => {
    const wrong = (...argv: string[]) => () => parseCliArgs({ argv });
    expect(wrong("w", "--scop", "acme")).toThrow("--scop");
    expect(wrong("w", "--scope")).toThrow("--scope");
    expect(wrong("w", "extra")).toThrow("one target directory");
    expect(wrong("w", "--scope", "Acme Inc")).toThrow("Invalid scope");
    expect(wrong("w", "--scope", "acme", "--no-scope")).toThrow("exclude each other");
    expect(wrong("w", "--scope", "@checkstack")).toThrow("Checkstack's own packages");
  });

  it("has every option in the help text", () => {
    for (const option of [
      "--scope", "--no-scope", "--author", "--license", "--repository", "--family",
      "--packages", "--with-backend-api", "--version-tag", "--registry", "--no-git",
      "--yes", "--help",
    ]) {
      expect(CLI_HELP).toContain(option);
    }
  });
});

describe("validateScope", () => {
  it("accepts empty (unscoped) and valid scopes", () => {
    expect(validateScope("").valid).toBe(true);
    expect(validateScope("acme").valid).toBe(true);
    expect(validateScope("my-org").valid).toBe(true);
  });
  it("rejects a leading @ (normalized before) or uppercase", () => {
    expect(validateScope("@acme").valid).toBe(false);
    expect(validateScope("Acme").valid).toBe(false);
  });
});
