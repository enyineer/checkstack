import { expect, it } from "bun:test";
import { BROWSING_CAPABILITY_IDS } from "./upgrade-notices";

it("guests who may see systems are not told that guests see nothing", () => {
  // Comes from a guest preset by id: a renamed preset would empty the list and
  // show the notice on every instance.
  expect(BROWSING_CAPABILITY_IDS.length).toBeGreaterThan(0);
  expect(BROWSING_CAPABILITY_IDS).not.toContain("statuspage.viewPublished");
});
