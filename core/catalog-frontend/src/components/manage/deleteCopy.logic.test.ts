import { describe, expect, test } from "bun:test";
import type { CatalogBulkDeleteStatus } from "@checkstack/catalog-common";
import {
  bulkAddMessage,
  bulkDeleteMessage,
  groupDeleteLoses,
} from "./deleteCopy.logic";

describe("groupDeleteLoses", () => {
  test("says the systems stay", () => {
    expect(groupDeleteLoses({ systemCount: 2 })).toBe(
      "Its 2 systems stay, they just leave this group.",
    );
    expect(groupDeleteLoses({ systemCount: 1 })).toBe(
      "Its 1 system stays, it just leaves this group.",
    );
  });
  test("says that an empty group holds nothing", () => {
    expect(groupDeleteLoses({ systemCount: 0 })).toBe("No system is in it.");
  });
});

describe("bulkDeleteMessage", () => {
  const result = (status: CatalogBulkDeleteStatus) => ({ id: status, status });

  test("says how many went when all of them did", () => {
    expect(
      bulkDeleteMessage({
        results: [result("deleted"), result("notFound")],
        singular: "system",
      }),
    ).toEqual({ text: "2 systems deleted.", complete: true });
  });

  test("says in the same message what was kept and why", () => {
    expect(
      bulkDeleteMessage({
        results: [
          result("deleted"),
          result("managedInGit"),
          result("managedInGit"),
          result("forbidden"),
          result("error"),
        ],
        singular: "group",
      }),
    ).toEqual({
      text: "1 group deleted. Kept: 2 managed in Git, 1 not yours to delete, 1 failed.",
      complete: false,
    });
  });
});

describe("bulkAddMessage", () => {
  test("reports once, with the failures", () => {
    const ok = "3 systems added to the group.";
    expect(bulkAddMessage({ total: 3, failed: 0, ok })).toBe(ok);
    expect(bulkAddMessage({ total: 3, failed: 1, ok })).toBe(
      "Could not add 1 of 3. The others were added.",
    );
    expect(bulkAddMessage({ total: 3, failed: 3, ok })).toBe(
      "Could not add them. Try again.",
    );
  });
});
