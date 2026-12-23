import { expect, it } from "bun:test";
import { stableHash } from "./stable-hash";

it("never changes: its values are stored", () => {
  expect(stableHash({ text: "" })).toBe("811c9dc5");
  expect(stableHash({ text: "a" })).toBe("e40c292c");
  expect(stableHash({ text: "foobar" })).toBe("bf9cf968");
});
