import { describe, test, expect } from "bun:test";
import { Server } from "lucide-react";
import { resolveSubjectKindRenderer } from "./SubjectKinds";

describe("resolveSubjectKindRenderer", () => {
  const kinds = [
    { kind: "catalog.system", label: "System", icon: Server },
    { kind: "catalog.group", label: "Group", icon: Server },
  ];

  test("returns the generic fallback renderer for an undeclared kind", () => {
    const renderer = resolveSubjectKindRenderer({
      kinds,
      kind: "never-declared.kind",
    });
    expect(renderer.label).toBe("Subject");
    // a fallback icon is always provided.
    expect(renderer.icon).toBeDefined();
  });

  test("resolves a declared kind to its renderer", () => {
    const renderer = resolveSubjectKindRenderer({
      kinds,
      kind: "catalog.system",
    });
    expect(renderer.label).toBe("System");
    expect(renderer.icon).toBe(Server);
  });

  test("an unknown kind still falls back when others are declared", () => {
    expect(resolveSubjectKindRenderer({ kinds, kind: "c.d" }).label).toBe(
      "Subject",
    );
  });

  test("falls back when no plugin declared any kind", () => {
    expect(resolveSubjectKindRenderer({ kinds: [], kind: "a.b" }).label).toBe(
      "Subject",
    );
  });
});
