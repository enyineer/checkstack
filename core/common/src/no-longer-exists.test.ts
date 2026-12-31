import { describe, expect, test } from "bun:test";
import { noLongerExistsText } from "./no-longer-exists";

describe("noLongerExistsText", () => {
  test("names the kind of record, never an id", () => {
    expect(noLongerExistsText({ thing: "system" })).toBe("This system no longer exists.");
    expect(noLongerExistsText({ thing: "status page" })).toBe("This status page no longer exists.");
  });
});
