import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { GitOpsApi, gitopsAccess, type Provenance } from "@checkstack/gitops-common";
import { ProvenanceStatus } from "./ProvenanceStatus";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const READ = ruleId(gitopsAccess.provenance.read);
const OPERATE = ruleId(gitopsAccess.provider.operate);
const MANAGE = ruleId(gitopsAccess.provider.manage);

const entry = (over: Partial<Provenance> & Pick<Provenance, "id" | "status">): Provenance => ({
  apiVersion: "checkstack.dev/v1",
  namespace: "checkstack.dev",
  kind: "System",
  entityName: "payments-api",
  entityTitle: "Payments API",
  entityId: "s1",
  providerId: "p1",
  repository: "acme/platform",
  filePath: ".checkstack/payments.yaml",
  sourceUrl: "https://git.example.com/acme/platform/payments.yaml",
  lastSyncHash: "h",
  errorMessage: null,
  warnings: [],
  lastSyncedAt: new Date("2026-01-01T00:00:00Z"),
  createdAt: new Date("2026-01-01T00:00:00Z"),
  ...over,
});

const GONE = entry({ id: "e1", status: "orphaned" });
const SYNCED = entry({ id: "e2", status: "synced", kind: "Healthcheck", entityTitle: "Homepage" });

function renderStatus({
  entries,
  rules = [READ, OPERATE, MANAGE],
  fail = false,
}: {
  entries: Provenance[];
  rules?: string[];
  fail?: boolean;
}) {
  return renderPlugin({
    ui: <ProvenanceStatus />,
    as: userPersona({ rules }),
    apis: [
      mockApi(GitOpsApi, {
        listProvenance: async ({ status }: { status?: string }) => {
          if (fail) throw new Error("getaddrinfo ENOTFOUND db");
          const items = entries.filter((item) => item.status === status);
          return { items, total: items.length, limit: 50, offset: 0 };
        },
        confirmOrphanDeletion: async () => ({ success: true }),
        dismissOrphan: async () => ({ success: true }),
      }),
    ],
  });
}

const callsOf = (view: Awaited<ReturnType<typeof renderStatus>>, procedure: string) =>
  view.calls.filter((call) => call.procedure === procedure).map(({ input }) => input);

describe("ProvenanceStatus", () => {
  it("opens on what is no longer in Git, with actions that say what they do", async () => {
    const view = await renderStatus({ entries: [GONE, SYNCED] });
    expect((await view.findAllByText("Payments API")).length).toBeGreaterThan(0);
    expect(view.queryByText("Homepage")).toBeNull();
    expect(view.container.textContent).not.toMatch(/orphan|\bentit|\bdismiss/i);

    fireEvent.click((await view.findAllByRole("button", { name: /Keep in Checkstack/ }))[0]!);
    await waitFor(() => expect(callsOf(view, "dismissOrphan")).toEqual([{ provenanceId: "e1" }]));
  });

  it("deletes only after the question, which names the item", async () => {
    const view = await renderStatus({ entries: [GONE] });
    fireEvent.click((await view.findAllByLabelText(/^More actions for /))[0]!);
    fireEvent.click(await view.findByRole("menuitem", { name: /Delete/ }));
    expect(callsOf(view, "confirmOrphanDeletion")).toEqual([]);
    fireEvent.click(await view.findByRole("button", { name: "Delete system" }));
    await waitFor(() =>
      expect(callsOf(view, "confirmOrphanDeletion")).toEqual([{ provenanceId: "e1" }]),
    );
  });

  it("offers nothing to a reader", async () => {
    const view = await renderStatus({ entries: [GONE], rules: [READ] });
    await view.findAllByText("Payments API");
    expect(view.queryByRole("button", { name: /Keep in Checkstack/ })).toBeNull();
    expect(view.queryAllByLabelText(/^More actions for /)).toHaveLength(0);
  });

  it("shows the synced items when nothing waits, with the file as a link and the kind in words", async () => {
    const view = await renderStatus({ entries: [SYNCED] });
    expect((await view.findAllByText("Homepage")).length).toBeGreaterThan(0);
    expect(view.getAllByText("Health check").length).toBeGreaterThan(0);
    const [link] = view.getAllByRole("link", { name: "acme/platform/.checkstack/payments.yaml" });
    expect(link?.getAttribute("href")).toBe(SYNCED.sourceUrl);
  });

  it("says that it could not load, not that nothing is synced", async () => {
    const view = await renderStatus({ entries: [], fail: true });
    expect(await view.findByText("Could not load the sync status.")).toBeTruthy();
    expect(view.queryByText("Nothing synced from Git yet")).toBeNull();
    expect(view.container.textContent).not.toContain("ENOTFOUND");
  });
});
