import { describe, expect, it } from "bun:test";
import { addDependencyHref, wantsAddForm } from "./system-hub.logic";

describe("addDependencyHref", () => {
  it("links the Dependencies tab of the system with the add intent", () => {
    expect(addDependencyHref({ systemId: "s1" })).toBe(
      "/systems/s1/dependencies?action=add",
    );
  });
});

describe("wantsAddForm", () => {
  it("is true only for the add intent", () => {
    expect(wantsAddForm({ searchParams: new URLSearchParams("action=add") })).toBe(
      true,
    );
    expect(wantsAddForm({ searchParams: new URLSearchParams("action=x") })).toBe(
      false,
    );
    expect(wantsAddForm({ searchParams: new URLSearchParams("") })).toBe(false);
  });
});
