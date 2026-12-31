import { describe, expect, test } from "bun:test";
import { createAlertHandoff } from "./alert-handoff";
import type { PageRow } from "./page-store";

const KEY = "svc-key-SECRET-123";
const page = {
  id: "pg1",
  systemId: "s1",
  severity: "critical",
  externalAlertId: "ext-1",
  handoffTarget: null,
} as unknown as PageRow;

function build({
  kind = "external" as "builtin" | "external",
  secretName = "goalert-key" as string | null,
  alerts = true,
  closeFails = true,
  pageUrl = "https://checkstack.test/oncall/pages/pg1" as string | null,
}: {
  kind?: "builtin" | "external";
  secretName?: string | null;
  alerts?: boolean;
  closeFails?: boolean;
  pageUrl?: string | null;
} = {}) {
  const created: unknown[] = [];
  const resolved: unknown[] = [];
  const logs: string[] = [];
  const handle = {
    id: "oncall-goalert.goalert",
    kind,
    capabilities: { shifts: true, alerts },
    definition: { label: "GoAlert" },
    createAlert: async (a: unknown) => {
      created.push(a);
      return { externalAlertId: "ext-1" };
    },
    resolveAlert: async (a: unknown) => {
      resolved.push(a);
      if (closeFails) throw new Error(`boom with ${KEY}`);
    },
  };
  const handoff = createAlertHandoff({
    resolver: {
      effectiveAttachmentForSystem: async () => ({
        attachmentId: "att",
        schedule: {
          id: "sch",
          providerId: handle.id,
          providerConfigRef: "conn",
        },
      }),
    } as never,
    providers: { get: () => handle } as never,
    service: {
      externalServiceSecretOf: async () => secretName,
      externalAlertSettingsOf: async () => ({
        priority: "P1",
        escalationTarget: "team-a",
      }),
    } as never,
    secrets: { resolver: { resolveSecret: async () => KEY } },
    logger: { warn: (m: string) => logs.push(m) },
    pageUrl: () => pageUrl,
  });
  return { handoff, created, resolved, logs };
}

describe("alert hand-off", () => {
  test("raises an alert keyed by the page id with the service key from the secret", async () => {
    const t = build();
    const out = await t.handoff.open({ page, summary: "Down", onTarget: async () => {} });
    expect(out).toEqual({ externalAlertId: "ext-1", provider: "GoAlert" });
    expect(t.created).toEqual([
      expect.objectContaining({
        connectionId: "conn",
        externalServiceId: KEY,
        dedupKey: "pg1",
        summary: "Down",
      }),
    ]);
  });
  test("passes severity, priority, escalation target and a link back to the page", async () => {
    const t = build();
    await t.handoff.open({ page, summary: "Down", onTarget: async () => {} });
    expect(t.created[0]).toMatchObject({
      severity: "critical",
      priority: "P1",
      escalationTarget: "team-a",
      links: [
        {
          label: "Open the on-call alert in Checkstack",
          url: "https://checkstack.test/oncall/pages/pg1",
        },
      ],
    });
  });
  test("without a public URL there are no links", async () => {
    const t = build({ pageUrl: null });
    await t.handoff.open({ page, summary: "Down", onTarget: async () => {} });
    expect(t.created[0]).toMatchObject({ links: [] });
  });
  test("no hand-off for a builtin schedule, no secret, or a provider without the alerts capability", async () => {
    for (const opts of [
      { kind: "builtin" as const },
      { secretName: null },
      { alerts: false },
    ]) {
      expect(await build(opts).handoff.open({ page, summary: "x", onTarget: async () => {} })).toBeNull();
    }
  });
  test("says where it goes before anything is raised there", async () => {
    const t = build();
    const targets: unknown[] = [];
    await t.handoff.open({
      page,
      summary: "Down",
      onTarget: async (target) => {
        expect(t.created).toEqual([]);
        targets.push(target);
      },
    });
    expect(targets).toEqual([
      {
        providerId: "oncall-goalert.goalert",
        connectionId: "conn",
        secretName: "goalert-key",
      },
    ]);
  });
  test("closes where it was raised, also when the system uses another schedule or none now", async () => {
    const t = build({ secretName: null, closeFails: false });
    await t.handoff.close({
      page: {
        ...page,
        externalAlertId: null,
        handoffTarget: {
          providerId: "oncall-goalert.goalert",
          connectionId: "old-conn",
          secretName: "old-key",
        },
      },
    });
    expect(t.resolved).toEqual([
      // Raised without an answer: known there by the key it was raised with.
      { connectionId: "old-conn", externalServiceId: KEY, externalAlertId: "pg1" },
    ]);
  });
  test("a place that is not known anymore is a failure, not closed", async () => {
    const t = build({ secretName: null, closeFails: false });
    await expect(t.handoff.close({ page })).rejects.toThrow();
    expect(t.resolved).toEqual([]);
  });
  test("a failing close never logs the key", async () => {
    const t = build();
    await expect(t.handoff.close({ page })).rejects.toThrow();
    expect(t.resolved).toHaveLength(1);
    expect(t.logs.join("\n")).not.toContain(KEY);
  });
});
