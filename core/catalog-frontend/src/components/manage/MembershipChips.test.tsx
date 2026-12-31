import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { MembershipChips } from "./MembershipChips";

afterEach(() => cleanup());

describe("MembershipChips", () => {
  it("shows with a chevron that the count opens a list", () => {
    const { getByRole } = render(
      <MembershipChips
        noun={{ one: "system", many: "systems" }}
        assigned={[{ id: "a", label: "API" }]}
        available={[]}
        canAdd
        canRemove={() => true}
        onAdd={() => {}}
        onRemove={() => {}}
        removeLabel={(item) => `Remove ${item.label}`}
        addLabel="Add a system"
      />,
    );
    const pill = getByRole("button", { name: /1 system/ });
    const chevron = pill.querySelector("svg.lucide-chevron-down");
    expect(chevron).not.toBeNull();
    expect(chevron?.closest(".truncate")).toBeNull();
  });
});
