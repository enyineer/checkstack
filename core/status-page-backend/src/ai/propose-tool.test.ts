import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { type AuthUser, type RpcClient } from "@checkstack/backend-api";
import {
  field,
  foreignResourceType,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import {
  StatusPageProposeInputSchema,
  type StatusPage,
  type StatusPageProposeInput,
} from "@checkstack/status-page-common";
import { ToolValidationError } from "@checkstack/ai-backend-api";
import { stubRpcClient } from "@checkstack/test-utils-backend";
import { registerContentWidgets } from "../content-widgets";
import { defineWidgetType } from "@checkstack/status-page-backend-api";
import { createWidgetTypeRegistry } from "../widget-registry";
import {
  createStatusPageProposeTool,
  previewStatusPageDraft,
  type SlugTakenCheck,
} from "./propose-tool";

const SYSTEM = foreignResourceType({ qualified: "catalog.system" });

/** A domain-style widget: binds systems by id (like system health). */
const RowsConfigSchema = z.object({
  systemIds: field
    .resource({ type: SYSTEM, action: "manage", multiple: true, label: "Systems" })
    .default([]),
  days: field.number({ label: "Days", integer: true, min: 1, max: 90 }).default(90),
});

function registry() {
  const r = createWidgetTypeRegistry();
  registerContentWidgets(r);
  r.register({
    definition: defineWidgetType({
      id: "systemHealth",
      label: "System health",
      description: "One row per system.",
      category: "Status",
      binding: "systems",
      config: new Versioned({ version: 1, schema: RowsConfigSchema }),
      dtoSchema: z.object({}),
      boundResources: (config) =>
        config.systemIds.map((id) => ({ resourceType: "catalog.system", resourceId: id })),
      resolvePublic: async () => ({}),
    }),
    pluginMetadata: testPluginMetadata({ pluginId: "statuspage" }),
  });
  return r;
}

const existing: StatusPage = {
  id: "page-1",
  slug: "acme",
  title: "Acme status",
  visibility: "public",
  theme: { mode: "auto" },
  draftLayout: [
    { id: "intro", type: "statuspage.heading", config: { text: "Services", level: 2 } },
    { id: "health", type: "statuspage.systemHealth", config: { systemIds: ["s-1"], days: 90 } },
    { id: "rule", type: "statuspage.divider", config: {} },
  ],
  publishedLayout: null,
  published: false,
  publishedAt: null,
  customDomain: null,
  emailSubscriptionsEnabled: false,
  emailSubscribersHourlyQuota: null,
  emailVerificationRequired: true,
  publishedEnvironmentIds: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

function clientWith({
  page = existing,
  calls = [],
}: {
  page?: StatusPage | null;
  calls?: Array<{ method: string; input: unknown }>;
} = {}): RpcClient {
  const api = {
    getStatusPage: async () => page,
    createStatusPage: async (input: { title: string; slug: string }) => {
      calls.push({ method: "createStatusPage", input });
      return { ...existing, id: "page-new", title: input.title, slug: input.slug, draftLayout: [] };
    },
    updateStatusPage: async (input: { id: string }) => {
      calls.push({ method: "updateStatusPage", input });
      return { ...existing, id: input.id };
    },
  };
  return stubRpcClient({ forPlugin: () => api });
}

const notTaken: SlugTakenCheck = async () => false;

async function preview(
  input: StatusPageProposeInput,
  { isSlugTaken = notTaken, page }: { isSlugTaken?: SlugTakenCheck; page?: StatusPage | null } = {},
) {
  return previewStatusPageDraft({
    input: StatusPageProposeInputSchema.parse(input),
    rpcClient: clientWith({ page }),
    registry: registry(),
    isSlugTaken,
  });
}

/** The issues a rejected draft reports, as `path: message`. */
async function rejection(
  input: StatusPageProposeInput,
  options?: Parameters<typeof preview>[1],
): Promise<string[]> {
  try {
    await preview(input, options);
  } catch (error) {
    expect(error).toBeInstanceOf(ToolValidationError);
    return (error as ToolValidationError).issues.map(
      (issue) => `${issue.path.join(".")}: ${issue.message}`,
    );
  }
  throw new Error("expected the draft to be rejected");
}

describe("statuspage.propose dry run: a valid draft", () => {
  test("a new page with a layout is summarized, not diffed", async () => {
    const result = await preview({
      title: "Acme status",
      slug: "acme-public",
      draftLayout: [
        { id: "health", type: "statuspage.systemHealth", config: { systemIds: ["s-1"] } },
        { id: "note", type: "statuspage.text", config: { markdown: "Hello" } },
      ],
    });
    expect(result.summary).toBe(
      'Create status page "Acme status" at /status/acme-public with 2 blocks (System health, Text), unpublished.',
    );
    expect(result.diff).toBeUndefined();
  });

  test("an omitted block config is the widget's defaults", async () => {
    const result = await preview({
      title: "Acme",
      slug: "acme-2",
      draftLayout: [{ id: "rule", type: "statuspage.divider" }],
    });
    expect(result.summary).toContain("1 block");
  });

  test("a binding widget that binds nothing is accepted with a warning", async () => {
    const result = await preview({
      title: "Acme",
      slug: "acme-3",
      draftLayout: [{ id: "health", type: "statuspage.systemHealth", config: {} }],
    });
    expect(result.summary).toContain("Warnings: draftLayout.0.config: The System health block has no systems or groups yet");
  });
});

describe("statuspage.propose dry run: every kind of invalid draft", () => {
  test("an unknown widget type names the registered ones", async () => {
    const issues = await rejection({
      title: "Acme",
      slug: "acme-x",
      draftLayout: [{ id: "x", type: "statuspage.chart", config: {} }],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toStartWith('draftLayout.0.type: Unknown widget type "statuspage.chart". Use one of:');
    expect(issues[0]).toContain('"statuspage.systemHealth"');
    expect(issues[0]).toContain("Fix: Use a widget type id listed by statuspage_listWidgetTypes.");
  });

  test("an invalid config value is reported at its field", async () => {
    const issues = await rejection({
      title: "Acme",
      slug: "acme-x",
      draftLayout: [{ id: "h", type: "statuspage.heading", config: { text: "Hi", level: 7 } }],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toStartWith("draftLayout.0.config.level:");
    expect(issues[0]).toContain('configSchema of "statuspage.heading"');
  });

  test("a missing required config field is reported", async () => {
    const issues = await rejection({
      title: "Acme",
      slug: "acme-x",
      draftLayout: [{ id: "logo", type: "statuspage.image", config: { alt: "Logo" } }],
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toStartWith("draftLayout.0.config.url:");
  });

  test("a field the widget does not have is reported", async () => {
    const issues = await rejection({
      title: "Acme",
      slug: "acme-x",
      draftLayout: [{ id: "rule", type: "statuspage.divider", config: { color: "red" } }],
    });
    expect(issues[0]).toStartWith('draftLayout.0.config.color: The Divider config has no field "color"');
  });

  test("an id placeholder copied from an example is rejected", async () => {
    const issues = await rejection({
      title: "Acme",
      slug: "acme-x",
      draftLayout: [
        { id: "health", type: "statuspage.systemHealth", config: { systemIds: ["<catalog.system id>"] } },
      ],
    });
    expect(issues).toEqual([
      "draftLayout.0.config.systemIds.0: This is still an example placeholder, not a real id. Fix: Look the id up (catalog.system ids with catalog_listSystems, catalog.group ids with catalog_listGroups) and put the real id here.",
    ]);
  });

  test("a new page needs a title and a slug", async () => {
    const issues = await rejection({ draftLayout: [] });
    expect(issues.map((issue) => issue.split(":")[0])).toEqual(["title", "slug"]);
  });

  test("a slug another page uses is rejected", async () => {
    const issues = await rejection(
      { title: "Acme", slug: "taken" },
      { isSlugTaken: async () => true },
    );
    expect(issues).toEqual([
      'slug: The slug "taken" is already used by another status page. Fix: Pick a different slug.',
    ]);
  });

  test("every problem comes back at once", async () => {
    const issues = await rejection({
      slug: "acme-x",
      draftLayout: [
        { id: "a", type: "statuspage.nope" },
        { id: "b", type: "statuspage.heading", config: { level: 0 } },
        { id: "c", type: "statuspage.image", config: {} },
        { id: "d", type: "statuspage.systemHealth", config: { systemIds: ["<catalog.system id>"] } },
      ],
    });
    expect(issues.map((issue) => issue.split(":")[0])).toEqual([
      "title",
      "draftLayout.0.type",
      "draftLayout.1.config.level",
      "draftLayout.2.config.url",
      "draftLayout.3.config.systemIds.0",
    ]);
  });

  test("an edit of a page the caller cannot see fails with how to find ids", async () => {
    await expect(preview({ statusPageId: "missing" }, { page: null })).rejects.toThrow(
      "Status page missing was not found or you cannot view it",
    );
  });

  test("the slug of the edited page itself is free", async () => {
    let asked: { slug: string; exceptId?: string } | undefined;
    await preview(
      { statusPageId: "page-1", slug: "acme" },
      {
        isSlugTaken: async (args) => {
          asked = args;
          return false;
        },
      },
    );
    expect(asked).toEqual({ slug: "acme", exceptId: "page-1" });
  });
});

describe("statuspage.propose dry run: an update shows a before -> after diff", () => {
  test("settings and layout changes, block by block", async () => {
    const result = await preview({
      statusPageId: "page-1",
      title: "Acme platform status",
      visibility: "public",
      emailSubscriptionsEnabled: true,
      draftLayout: [
        { id: "health", type: "statuspage.systemHealth", config: { systemIds: ["s-1", "s-2"], days: 90 } },
        { id: "intro", type: "statuspage.heading", config: { text: "Services", level: 2 } },
        { id: "links", type: "statuspage.links", config: { links: [{ label: "Help", url: "https://example.com" }] } },
      ],
    });
    expect(result.summary).toBe(
      'Update status page "Acme status": set "Title", set "Email subscriptions", add 1 block, remove 1 block, change 1 block, reorder blocks.',
    );
    // Labelled as on screen: no block id and no field name reaches the card.
    expect(result.diff?.map(({ label, before, after }) => ({ label, before, after }))).toEqual([
      { label: "Title", before: "Acme status", after: "Acme platform status" },
      { label: "Email subscriptions", before: false, after: true },
      { label: expect.stringMatching(/^Block System health > /), before: undefined, after: "s-2" },
      {
        label: "Block Links",
        before: undefined,
        after: { links: [{ label: "Help", url: "https://example.com" }] },
      },
      { label: "Block Divider", before: "No settings", after: undefined },
      {
        label: "Order of the blocks",
        before: ["Heading", "System health"],
        after: ["System health", "Heading"],
      },
    ]);
  });

  test("an unchanged value is not a change; an empty environment list is 'all'", async () => {
    const result = await preview({
      statusPageId: "page-1",
      visibility: "public",
      publishedEnvironmentIds: [],
    });
    expect(result.summary).toBe('Update status page "Acme status": no changes.');
    expect(result.diff).toEqual([]);
  });
});

describe("statuspage.propose apply", () => {
  const principal = { type: "user", id: "u1" } as unknown as AuthUser;
  const tool = createStatusPageProposeTool({ registry: registry(), isSlugTaken: notTaken });

  test("is a mutate tool gated like the contract procedures it applies through", () => {
    expect(tool.id).toBe("statuspage.propose");
    expect(tool.effect).toBe("mutate");
    expect(tool.requiredAccessRules).toEqual(["statuspage.page.manage"]);
    expect(tool.teamGate).toEqual({
      ruleId: "statuspage.page.manage",
      objectType: "statuspage.page",
      action: "manage",
    });
  });

  test("an edit runs updateStatusPage as the user with the draft fields", async () => {
    const calls: Array<{ method: string; input: unknown }> = [];
    await tool.execute({
      input: StatusPageProposeInputSchema.parse({ statusPageId: "page-1", title: "New" }),
      principal,
      rpcClient: clientWith({ calls }),
    });
    expect(calls).toEqual([{ method: "updateStatusPage", input: { id: "page-1", title: "New" } }]);
  });

  test("a new page with a layout is created, then its draft is set", async () => {
    const calls: Array<{ method: string; input: unknown }> = [];
    const result = await tool.execute({
      input: StatusPageProposeInputSchema.parse({
        title: "Acme",
        slug: "acme",
        teamId: "team-1",
        draftLayout: [{ id: "rule", type: "statuspage.divider" }],
      }),
      principal,
      rpcClient: clientWith({ calls }),
    });
    expect(calls).toEqual([
      { method: "createStatusPage", input: { title: "Acme", slug: "acme", teamId: "team-1", publishedEnvironmentIds: undefined } },
      { method: "updateStatusPage", input: { id: "page-new", draftLayout: [{ id: "rule", type: "statuspage.divider" }] } },
    ]);
    expect(result.next).toContain("statuspage_publishStatusPage");
  });

  test("a new page without layout or settings is only created", async () => {
    const calls: Array<{ method: string; input: unknown }> = [];
    await tool.execute({
      input: StatusPageProposeInputSchema.parse({ title: "Acme", slug: "acme" }),
      principal,
      rpcClient: clientWith({ calls }),
    });
    expect(calls.map((call) => call.method)).toEqual(["createStatusPage"]);
  });
});
