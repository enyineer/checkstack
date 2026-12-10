import { describe, expect, it } from "bun:test";
import { parseCreateArgs, typesForKind } from "./create-args";

describe("parseCreateArgs", () => {
  it("parses the fully non-interactive form", () => {
    expect(
      parseCreateArgs({
        argv: ["widget", "--kind", "full", "--location", "plugins", "--yes"],
      }),
    ).toEqual({
      name: "widget",
      kind: "full",
      location: "plugins",
      description: undefined,
      yes: true,
      help: false,
    });
  });

  it("leaves everything optional so missing values can be prompted", () => {
    const args = parseCreateArgs({ argv: [] });
    expect(args.name).toBeUndefined();
    expect(args.kind).toBeUndefined();
    expect(args.yes).toBe(false);
  });

  it("accepts the -y short flag and a description", () => {
    const args = parseCreateArgs({
      argv: ["widget", "-y", "--description", "My widget"],
    });
    expect(args.yes).toBe(true);
    expect(args.description).toBe("My widget");
  });

  it("rejects an unknown kind", () => {
    expect(() => parseCreateArgs({ argv: ["widget", "--kind", "lambda"] })).toThrow(
      "--kind",
    );
  });

  it("rejects an unknown location", () => {
    expect(() =>
      parseCreateArgs({ argv: ["widget", "--location", "packages"] }),
    ).toThrow("--location");
  });

  it("rejects an invalid name", () => {
    expect(() => parseCreateArgs({ argv: ["Bad_Name"] })).toThrow("Invalid name");
  });

  it("rejects more than one positional", () => {
    expect(() => parseCreateArgs({ argv: ["a", "b"] })).toThrow("at most one");
  });
});

describe("typesForKind", () => {
  it("emits the whole plugin for full and when unspecified", () => {
    expect(typesForKind({ kind: "full" })).toEqual([
      "common",
      "backend",
      "frontend",
    ]);
    expect(typesForKind({ kind: undefined })).toEqual([
      "common",
      "backend",
      "frontend",
    ]);
  });

  it("emits one package for a single kind", () => {
    expect(typesForKind({ kind: "react" })).toEqual(["react"]);
  });
});
