import { describe, expect, it } from "bun:test";
import { buildTargetUri } from "./config";
import { cleanPhoneNumber } from "./phone-number";
import { testConfig } from "./test-support/config";

describe("cleanPhoneNumber", () => {
  it.each([
    ["0251/12345", "025112345"],
    ["+49 251 12345", "+4925112345"],
    [" (0251) 123-45.6 ", "0251123456"],
    ["[030] 1234", "0301234"],
    ["**62#", "**62#"],
  ])("cleans %p", (typed, wire) => {
    expect(cleanPhoneNumber({ number: typed })).toBe(wire);
  });

  it.each(["john.doe", "trunk-01a", "alice", "+49abc"])(
    "leaves the account name %p alone",
    (name) => {
      expect(cleanPhoneNumber({ number: name })).toBe(name);
    },
  );

  it("is what the dialled number goes through", () => {
    expect(
      buildTargetUri({
        to: "0251/123.45",
        config: testConfig({ port: 5060 }),
      }),
    ).toBe("sip:025112345@127.0.0.1");
  });
});
