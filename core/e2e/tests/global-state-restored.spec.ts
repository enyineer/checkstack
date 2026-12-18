import { test, expect } from "@checkstack/test-utils-frontend/playwright";

/**
 * Guard for the shared E2E instance: it runs after every other admin spec
 * (see GLOBAL_STATE_GUARD in playwright.config.ts) and fails when one of them
 * left a platform-wide singleton configured. The large-file storage class is
 * unset on a fresh instance and several specs assert exactly that, so a spec
 * that selects an adapter for it must turn it off again; otherwise the result
 * of a later spec depends on file order.
 */
test("no spec left large-file storage configured", async ({ request }) => {
  const res = await request.post("/api/storage/getOverview", {
    data: { json: {} },
  });
  expect(res.ok(), `getOverview: ${await res.text()}`).toBeTruthy();
  const { json } = (await res.json()) as {
    json: { classes: Array<{ sizeClass: string; adapterId: string | null }> };
  };
  const large = json.classes.find((c) => c.sizeClass === "large");
  expect(
    large?.adapterId ?? null,
    "a spec selected a large-file adapter and did not turn it off",
  ).toBeNull();
});
