import { describe, expect, it } from "bun:test";
import { withBrowserTimeZone } from "./userChannel.timeZone";

const schema = {
  properties: {
    phoneNumber: { type: "string" },
    timeZone: { type: "string", "x-time-zone": true },
  },
};
const zone = "Europe/Berlin";

describe("withBrowserTimeZone", () => {
  it("fills an empty time zone field with the browser's zone", () => {
    expect(
      withBrowserTimeZone({ schema, config: { phoneNumber: "+49" }, zone }),
    ).toEqual({ phoneNumber: "+49", timeZone: zone });
  });

  it("keeps a saved zone, and leaves other channels alone", () => {
    const saved = { timeZone: "Asia/Tokyo" };
    expect(withBrowserTimeZone({ schema, config: saved, zone })).toEqual(saved);
    expect(
      withBrowserTimeZone({ schema: undefined, config: {}, zone }),
    ).toEqual({});
  });
});
