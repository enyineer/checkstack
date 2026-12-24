import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent, waitFor } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { BackstageApi } from "@checkstack/backstage-common";
import { gitopsAccess } from "@checkstack/gitops-common";
import { BackstageSetupSection } from "./BackstageSetupSection";

afterEach(() => cleanup());

const ruleId = (rule: { pluginId: string; id: string }) => `${rule.pluginId}.${rule.id}`;
const ADMIN = [
  ruleId(authAccess.teams.manage),
  ruleId(authAccess.users.manage),
  ruleId(gitopsAccess.provider.manage),
  ruleId(gitopsAccess.provider.read),
];

const providers = [
  { id: "a", name: "Production", target: "https://backstage.acme.dev" },
  { id: "b", name: "Staging", target: "https://staging.acme.dev" },
];

const teamPlan = (providerId: string) => ({
  previewId: `preview-${providerId}`,
  summary: "2 teams, 3 members to add, 1 to remove",
  orphanTeams: [{ id: "t9", name: "Old crew" }],
  teams: [
    {
      groupRef: "group:default/payments",
      teamName: `Payments ${providerId}`,
      action: "create" as const,
      mappingSource: "new" as const,
      addMembers: ["u1", "u2"],
      removeMembers: [],
      unresolvedMembers: ["user:default/nora"],
      summary: "Create team Payments",
    },
    {
      groupRef: "group:default/infra",
      teamName: "Infra",
      teamId: "t2",
      action: "update" as const,
      mappingSource: "map" as const,
      addMembers: ["u3"],
      removeMembers: ["u4"],
      unresolvedMembers: [],
      summary: "Update team Infra",
    },
  ],
});

const matches = [
  { userRef: "user:default/alice", userId: "u1", key: "cn=alice", account: { userId: "u1", name: "Alice Doe", email: "alice@acme.dev" } },
  { userRef: "user:default/bob", userId: "u2", key: "cn=bob", account: { userId: "u2", name: "Bob Roe" } },
];

const strategy = (names: { id: string; label: string }) => ({
  ...names,
  kind: "oauth" as const,
  requiresManualRegistration: false,
  supportsConnect: false,
});

function renderSetup({
  list = providers.slice(0, 1),
  rules = ADMIN,
  applyTeamSync = async () => ({
    created: 1, updated: 1, added: 3, removed: 1, orphanTeams: [], unresolvedMembers: [],
  }),
  previewTeamSync = async ({ providerId }: { providerId: string }) => teamPlan(providerId),
}: {
  list?: typeof providers;
  rules?: string[];
  applyTeamSync?: () => Promise<{
    created: number; updated: number; added: number; removed: number; orphanTeams: []; unresolvedMembers: [];
  }>;
  previewTeamSync?: (input: { providerId: string }) => Promise<ReturnType<typeof teamPlan>>;
} = {}) {
  return renderPlugin({
    ui: <BackstageSetupSection />,
    as: userPersona({ rules }),
    apis: [
      mockApi(BackstageApi, {
        listImportProviders: async () => list,
        previewImport: async () => ({
          ok: true,
          error: null,
          plan: {
            create: [{ entityRef: "component:default/pay-api", systemName: "Pay API", systemKey: "k1", action: "create" as const, summary: "x" }],
            update: [],
            unchangedCount: 4,
            orphan: [{ systemName: "Old shop", systemKey: "backstage-old-shop-1" }],
            summary: "1 new, 0 changed, 1 no longer in Backstage",
          },
        }),
        previewTeamSync,
        applyTeamSync,
        previewIdentityMapping: async () => ({
          method: "directory" as const,
          matched: matches,
          ambiguous: [
            {
              key: "cn=shared",
              userRefs: ["user:default/carol", "user:default/dave"],
              accounts: [{ userId: "u3", name: "Carol Poe" }],
            },
          ],
          counts: { matched: 2, noAccount: 0, ambiguous: 1 },
          unmatchedBackstage: [],
          summary: "2 matched",
        }),
        confirmIdentityMapping: async () => ({ confirmed: 2, skipped: 0 }),
      }),
      mockApi(AuthApi, {
        getEnabledStrategies: async () => [
          strategy({ id: "ldap", label: "LDAP" }),
          strategy({ id: "oidc", label: "Company SSO" }),
        ],
      }),
    ],
  });
}

type View = Awaited<ReturnType<typeof renderSetup>>;
const callsOf = (view: View, procedure: string) =>
  view.calls.filter((call) => call.procedure === procedure);
const button = (view: View, name: string) => view.getByRole("button", { name }) as HTMLButtonElement;

async function choose(view: View, trigger: RegExp, option: RegExp) {
  const box = await view.findByRole("combobox", { name: trigger });
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.keyDown(await view.findByRole("option", { name: option }), { key: "Enter" });
}

describe("Backstage setup: one provider for the whole page", () => {
  it("keeps the plan when somebody else adds a second provider", async () => {
    const list = providers.slice(0, 1);
    const view = await renderSetup({
      list,
      // The preview reads the list again, and by then there are two.
      previewTeamSync: async ({ providerId }) => {
        list.push(providers[1]!);
        return teamPlan(providerId);
      },
    });
    await view.findByRole("button", { name: "Preview team sync" });
    fireEvent.click(button(view, "Preview team sync"));
    await waitFor(() => expect(callsOf(view, "listImportProviders").length).toBeGreaterThan(1));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect((await view.findAllByText("Payments a")).length).toBeGreaterThan(0);
    expect(view.queryByText("Choose the Backstage you want to work with.")).toBeNull();
  });

  it("is chosen already when there is only one, and applying names the preview on the screen", async () => {
    const view = await renderSetup();
    expect(await view.findAllByRole("combobox", { name: /Backstage provider/ })).toHaveLength(1);
    await waitFor(() => expect(button(view, "Preview team sync").disabled).toBe(false));
    expect(button(view, "Apply team sync").disabled).toBe(true);
    fireEvent.click(button(view, "Preview team sync"));
    await waitFor(() => expect(button(view, "Apply team sync").disabled).toBe(false));
    fireEvent.click(button(view, "Apply team sync"));
    const dialog = await view.findByRole("alertdialog").catch(() => view.findByRole("dialog"));
    expect(dialog.textContent).toContain("Creates 1 team and changes 1: 3 members added, 1 removed.");
    fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Apply team sync")!);
    await view.findByText(/Team sync applied: 1 team created, 1 updated, 3 members added, 1 removed\./);
    expect(callsOf(view, "applyTeamSync").map((call) => call.input)).toEqual([
      { providerId: "a", previewId: "preview-a" },
    ]);
    // Once applied, the old preview cannot be applied again.
    expect(button(view, "Apply team sync").disabled).toBe(true);
  });

  it("drops the preview when another provider is chosen, so it can never be applied to that one", async () => {
    const view = await renderSetup({ list: providers });
    expect(view.queryByRole("button", { name: "Preview team sync" })).toBeNull();
    await choose(view, /Backstage provider/, /Production/);
    fireEvent.click(await view.findByRole("button", { name: "Preview team sync" }));
    await view.findAllByText("Payments a");
    await choose(view, /Backstage provider/, /Staging/);
    await waitFor(() => expect(view.queryAllByText("Payments a")).toHaveLength(0));
    expect(button(view, "Apply team sync").disabled).toBe(true);
  });

  it("says why an apply was refused and asks for a new preview", async () => {
    const view = await renderSetup({
      applyTeamSync: async () => {
        throw new Error("The teams have changed since this preview.");
      },
    });
    fireEvent.click(await view.findByRole("button", { name: "Preview team sync" }));
    await waitFor(() => expect(button(view, "Apply team sync").disabled).toBe(false));
    fireEvent.click(button(view, "Apply team sync"));
    const dialog = await view.findByRole("alertdialog").catch(() => view.findByRole("dialog"));
    fireEvent.click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Apply team sync")!);
    expect((await view.findByText(/Could not apply the team sync\./)).textContent).toContain(
      "The teams have changed since this preview.",
    );
    expect(button(view, "Apply team sync").disabled).toBe(true);
  });
});

describe("Backstage setup: identity matching", () => {
  const preview = async (view: View) => {
    const start = (await view.findByRole("button", { name: "Preview matches" })) as HTMLButtonElement;
    await waitFor(() => expect(start.disabled).toBe(false));
    fireEvent.click(start);
    await view.findByRole("button", { name: "Link 2 accounts" });
  };

  it("shows the account of every match before anything is linked", async () => {
    const view = await renderSetup();
    await preview(view);
    for (const { account } of matches) {
      expect(view.getAllByText(account.name).length).toBeGreaterThan(0);
    }
    expect(view.getAllByText("alice@acme.dev").length).toBeGreaterThan(0);
    expect(view.getByText(/carol, dave/)).toBeTruthy();
    expect(view.getByText(/Carol Poe/)).toBeTruthy();
  });

  it("drops the matches when an input changes", async () => {
    const view = await renderSetup();
    await preview(view);
    await choose(view, /Checkstack sign-in method/, /Company SSO/);
    await waitFor(() => expect(view.queryByRole("button", { name: "Link 2 accounts" })).toBeNull());
    expect(callsOf(view, "confirmIdentityMapping")).toHaveLength(0);
  });
});

describe("Backstage setup: words", () => {
  it("uses the words of the glossary, and names what left Backstage", async () => {
    const view = await renderSetup();
    fireEvent.click(await view.findByRole("button", { name: "Preview team sync" }));
    await view.findAllByText("Old shop");
    await view.findByText(/No longer in Backstage: Old crew/);
    expect(view.getAllByText("New").length).toBeGreaterThan(0);
    const text = view.container.textContent ?? "";
    expect(text).not.toMatch(/orphan|vouched|dry run|\(s\)|\bentit|[+-]0\b/i);
  });

  it("leads to the provider form when there is none", async () => {
    const view = await renderSetup({ list: [] });
    expect(await view.findByRole("button", { name: "Add a Backstage provider" })).toBeTruthy();
  });

  it("says who can connect Backstage when the reader may not", async () => {
    const view = await renderSetup({ list: [], rules: [ruleId(authAccess.teams.manage)] });
    expect(await view.findByText(/Ask an administrator to add a Backstage provider/)).toBeTruthy();
    expect(view.queryByRole("button", { name: "Add a Backstage provider" })).toBeNull();
  });
});
