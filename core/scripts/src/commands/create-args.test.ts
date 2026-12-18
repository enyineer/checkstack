import { describe, expect, it } from "bun:test";
import { FAMILY_IDS } from "../scaffold/families";
import { CREATE_HELP, parseCreateArgs, typesForKind } from "./create-args";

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
      single: false,
      withBackendApi: false,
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

  it("--single asks for the whole plugin as one package", () => {
    const args = parseCreateArgs({ argv: ["widget", "--single", "--yes"] });
    expect(args.single).toBe(true);
    expect(args.kind).toBeUndefined();
    expect(parseCreateArgs({ argv: ["widget"] }).single).toBe(false);
  });

  it("--single cannot be combined with a single-package kind", () => {
    expect(() =>
      parseCreateArgs({ argv: ["widget", "--single", "--kind", "backend"] }),
    ).toThrow("--single");
    expect(
      parseCreateArgs({ argv: ["widget", "--single", "--kind", "full"] }).single,
    ).toBe(true);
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

describe("--with-backend-api", () => {
  it("adds the contract package to a full plugin, ahead of the backend", () => {
    const args = parseCreateArgs({ argv: ["widget", "--with-backend-api", "--yes"] });
    expect(args.withBackendApi).toBe(true);
    expect(typesForKind({ kind: args.kind, withBackendApi: true })).toEqual([
      "common",
      "backend-api",
      "backend",
      "frontend",
    ]);
  });

  it("adds it to a backend-only scaffold", () => {
    expect(typesForKind({ kind: "backend", withBackendApi: true })).toEqual([
      "backend-api",
      "backend",
    ]);
  });

  it("is a selectable kind on its own", () => {
    expect(parseCreateArgs({ argv: ["widget", "--kind", "backend-api"] }).kind).toBe(
      "backend-api",
    );
    expect(typesForKind({ kind: "backend-api" })).toEqual(["backend-api"]);
  });

  it("cannot be combined with --single or a kind that has no backend", () => {
    expect(() =>
      parseCreateArgs({ argv: ["widget", "--single", "--with-backend-api"] }),
    ).toThrow("--single");
    expect(() =>
      parseCreateArgs({ argv: ["widget", "--kind", "frontend", "--with-backend-api"] }),
    ).toThrow("--with-backend-api");
  });
});

describe("--family", () => {
  it("selects a plugin family and leaves the kind to it", () => {
    const args = parseCreateArgs({
      argv: ["acme", "--family", "notification-channel", "--yes"],
    });
    expect(args.family).toBe("notification-channel");
    expect(args.kind).toBeUndefined();
    expect(parseCreateArgs({ argv: ["acme"] }).family).toBeUndefined();
  });

  it("accepts every registered family", () => {
    for (const id of FAMILY_IDS) {
      expect(parseCreateArgs({ argv: ["acme", "--family", id] }).family).toBe(id);
    }
  });

  it("rejects an unknown family", () => {
    expect(() => parseCreateArgs({ argv: ["acme", "--family", "lambda"] })).toThrow(
      "--family",
    );
  });

  it("cannot be combined with --kind, --single or --with-backend-api", () => {
    for (const flags of [
      ["--kind", "backend"],
      ["--kind", "full"],
      ["--single"],
      ["--with-backend-api"],
    ]) {
      expect(() =>
        parseCreateArgs({
          argv: ["acme", "--family", "healthcheck-strategy", ...flags],
        }),
      ).toThrow("decides the packages itself");
    }
  });

  it("rejects a name that cannot become a plugin id with the family prefix", () => {
    expect(() =>
      parseCreateArgs({
        argv: ["a".repeat(60), "--family", "dashboard-widget"],
      }),
    ).toThrow("not a valid plugin id");
  });

  it("is documented in the help text with every family", () => {
    expect(CREATE_HELP).toContain("--family <id>");
    for (const id of FAMILY_IDS) expect(CREATE_HELP).toContain(id);
  });
});
