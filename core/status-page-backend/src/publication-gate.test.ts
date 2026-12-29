import { describe, expect, test } from "bun:test";
import { wideningChanges } from "./publication-gate";

const internal = {
  published: true,
  visibility: "authenticated" as const,
  publishedEnvironmentIds: ["prod"],
  emailSubscriptionsEnabled: false,
  emailVerificationRequired: true,
};

describe("wideningChanges", () => {
  test("names everything that shows a published page to more people", () => {
    expect(
      wideningChanges({
        page: internal,
        changes: {
          visibility: "public",
          publishedEnvironmentIds: null,
          emailSubscriptionsEnabled: true,
          emailVerificationRequired: false,
        },
      }),
    ).toHaveLength(4);
    for (const publishedEnvironmentIds of [[], ["prod", "dev"], ["dev"]]) {
      expect(
        wideningChanges({ page: internal, changes: { publishedEnvironmentIds } }),
      ).toEqual(["show more environments"]);
    }
  });

  test("lets a page be narrowed, saved unchanged, and changed before it is published", () => {
    expect(wideningChanges({ page: internal, changes: internal })).toEqual([]);
    expect(
      wideningChanges({
        page: { ...internal, visibility: "public", publishedEnvironmentIds: null, emailSubscriptionsEnabled: true, emailVerificationRequired: false },
        changes: internal,
      }),
    ).toEqual([]);
    expect(
      wideningChanges({
        page: { ...internal, published: false },
        changes: { visibility: "public", publishedEnvironmentIds: null },
      }),
    ).toEqual([]);
  });
});
