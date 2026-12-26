import { test, expect, findIdLeaks } from "@checkstack/test-utils-frontend/playwright";

/**
 * Self-test of the id-leak guard (`idLeakScan` fixture): the scanner flags a
 * raw UUID that is visible, and ignores one rendered through the escape hatch
 * (`data-id-display`, set by <IdText> / <CopyableValue>), a hidden one, and an
 * input's value. Runs on a blank page, so it needs no app data.
 */
const LEAKED = "4f0c8a52-6d0b-4c7e-9a43-2f5b1c8d9e10";
const EXEMPT = "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d";

// The fixture itself would (correctly) fail these pages, so opt out.
test.use({ idLeakGuard: false });

test("flags a visible UUID with its element path", async ({ page }) => {
  await page.setContent(
    `<main><p data-testid="owner">Owner: ${LEAKED}</p></main>`,
  );
  const leaks = await findIdLeaks({ page });
  expect(leaks).toHaveLength(1);
  expect(leaks[0]).toMatchObject({ id: LEAKED, where: "text" });
  expect(leaks[0]?.path).toContain('p[data-testid="owner"]');
});

test("flags a UUID in an accessible name", async ({ page }) => {
  await page.setContent(`<main><button aria-label="Remove ${LEAKED}">x</button></main>`);
  const leaks = await findIdLeaks({ page });
  expect(leaks.map((leak) => leak.where)).toEqual(["aria-label"]);
});

test("ignores an exempted id, hidden text and input values", async ({ page }) => {
  await page.setContent(`
    <main>
      <p>Request id: <code data-id-display="">${EXEMPT}</code></p>
      <div style="display:none">${LEAKED}</div>
      <input value="${LEAKED}" />
      <p>Healthy since 12:00</p>
    </main>`);
  expect(await findIdLeaks({ page })).toEqual([]);
});

test("flags a UUID inside a key-kind IdText but not a quoted one", async ({ page }) => {
  await page.setContent(`
    <main>
      <p>Request id: <code data-id-display="quote">${EXEMPT}</code></p>
      <p>Namespace <code data-id-display="key">${LEAKED}</code></p>
    </main>`);
  const leaks = await findIdLeaks({ page });
  expect(leaks.map((leak) => leak.id)).toEqual([LEAKED]);
});
