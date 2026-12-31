/**
 * Asserts that the features which exist only since the release candidates
 * survive the step to the release: each reads the same as on the candidate, and
 * each still works. Uses the credentials the candidate issued.
 */
import { z } from "zod";
import { createClient, signIn } from "./client";
import { lost } from "./compare";
import { RESPONDER, RESPONDER_HOOK, TEAM_HOOK, WAITED_CANDIDATE_HOOK, type CandidateSeeded } from "./seed-candidate";
import { UPSTREAM_HOST } from "./stack";
import type { Upstream } from "./upstream";
import { eventually, expectThat, inParallel, type Checks } from "./verify";

const record = z.record(z.string(), z.unknown());
const okSchema = z.object({ ok: z.boolean() }).loose();
const text = (value: unknown): string => JSON.stringify(value);

/**
 * What reads differently on purpose, each with its reason. Anything else that
 * changes between the candidate and the release fails the test.
 */
const INTENDED_CHANGES: ReadonlyArray<{ path: string; difference: RegExp; reason: string }> = [
  { path: "ai/v1/listSkills", difference: /^\.skills\[id=ai\.[^\]]+\]\.promptTemplate: /, reason: "texts of built-in skills ship with the release" },
  { path: "usage-reporting/v1/getStatus", difference: /^\.contributedMetrics\[[^\]]+\]\.label: /, reason: "labels ship with the release" },
  { path: "voice/v1/getAssistantSettings", difference: /^\.reason: /, reason: "the sentence ships with the release" },
  {
    path: "auth/v1/getRoles",
    difference: /\.capabilities\.effective lost "embed\.widget(View|Manage)"$/,
    reason: "renamed to embed.view and embed.manage (checked below)",
  },
  {
    path: "auth/v1/getRoles",
    difference: /^\[id=editor\]\.accessRules lost "embed\.widget\.manage"$/,
    reason: "configuring embeds needs an administrator since 1.0",
  },
  {
    path: "problems/v1/getProblem",
    difference: /^(\.story)?\.trend: "same" became (null|undefined)$/,
    reason: "a trend is only told when a measured value tells it",
  },
  {
    path: "notification/v1/listTeamChannels",
    difference: /\.address\.url: "[^"]+" became undefined$/,
    reason: "a webhook address is a secret since 1.0 (that it still works is checked below)",
  },
  {
    path: "voice/v1/listCallFlows",
    difference: /^\.flows\[id=default-alert-call\]\.nodeCount: 3 became 4$/,
    reason: "a default call flow nobody edited gets the steps of the release",
  },
  {
    path: "storage/v1/getOverview",
    difference: /^\.adapters\[id=[^\]]+\]\.configSchema\..*\.(x-placeholder|description|title): /,
    reason: "the texts of a settings form ship with the release",
  },
];

/** Everything the candidate answered reads the same. Before anything writes. */
export async function verifyCandidateReads({
  checks,
  baseUrl,
  seeded,
}: {
  checks: Checks;
  baseUrl: string;
  seeded: CandidateSeeded;
}): Promise<void> {
  const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
  await Promise.all(
    seeded.reads.map((read) => {
      const what = read.input === undefined ? "" : ` ${text(read.input).slice(0, 90)}`;
      return checks.check(`reads the same: ${read.path}${what}`, async () => {
        const { only } = read;
        const before = only ? Object.fromEntries(only.map((key) => [key, record.parse(read.value)[key]])) : read.value;
        const differences = lost({ before, after: await admin.call({ path: read.path, input: read.input }) }).filter(
          (line) => !INTENDED_CHANGES.some(({ path, difference }) => path === read.path && difference.test(line)),
        );
        expectThat(differences.length === 0, differences.slice(0, 12).join("\n"));
      });
    }),
  );
}

export async function verifyCandidate({
  checks,
  baseUrl,
  seeded,
  upstream,
  browser,
}: {
  checks: Checks;
  baseUrl: string;
  seeded: CandidateSeeded;
  upstream: Upstream;
  /** Whether the image under test can run browser checks. */
  browser: boolean;
}): Promise<void> {
  const { start, rest, done } = inParallel({ checks });
  const { ids } = seeded;
  const { candidate } = upstream;
  const upgradedAt = Date.now();
  const admin = createClient({ baseUrl, headers: seeded.adminHeaders });
  const call = (path: string, input?: unknown): Promise<unknown> => admin.call({ path: path.replace("/", "/v1/"), input });
  const hooksTo = (path: string): string[] => upstream.webhooks.filter((hook) => hook.path === path).map((hook) => hook.body);

  start("the built-in roles have the embed permissions under their new names", async () => {
    const roles = z
      .array(z.object({ id: z.string(), capabilities: z.object({ effective: z.array(z.string()) }).loose() }).loose())
      .parse(await call("auth/getRoles"));
    const has = (role: string, capability: string): boolean =>
      roles.find(({ id }) => id === role)?.capabilities.effective.includes(capability) ?? false;
    expectThat(has("admin", "embed.manage"), "the administrator cannot manage embeds");
    for (const role of ["admin", "editor", "responder", "viewer"]) expectThat(has(role, "embed.view"), `${role} cannot see embeds`);
  });

  start("the address of a team webhook is kept, but no longer shown", async () => {
    const channels = await call("notification/listTeamChannels", { teamId: ids.ledgerTeam });
    expectThat(text(channels).includes("Ledger alerts"), text(channels));
    expectThat(!text(channels).includes(TEAM_HOOK), text(channels));
  });

  // --- Sign-ins ---------------------------------------------------------------------------
  start("a personal access token issued by the candidate works", async () => {
    const own = createClient({ baseUrl, headers: { authorization: `Bearer ${seeded.accessToken}` } });
    expectThat(text(await own.call({ path: "catalog/v1/listSystems", input: {} })).includes("Ledger"), "it sees no systems");
  });
  start("the responder signs in with the password set on the candidate", async () => {
    const responder = await signIn({ baseUrl, email: RESPONDER.email, password: RESPONDER.password });
    const shifts = text(
      await responder.call({ path: "oncall/v1/myShifts", input: { from: new Date(), to: new Date(Date.now() + 86_400_000) } }),
    );
    expectThat(shifts.includes("Ledger rotation"), `no shift of the rotation: ${shifts.slice(0, 500)}`);
  });
  const wall = start("a wall display keeps showing its systems", async () => {
    const wall = text(
      await createClient({ baseUrl, headers: {} }).call({ path: "triage/v1/getWallLinkSnapshot", input: { token: seeded.wallToken } }),
    );
    expectThat(wall.includes('"state":"ok"') && wall.includes("Billing"), wall.slice(0, 600));
  });

  // --- Storage, outbound network, speech ------------------------------------------------------
  start("the storage adapter still signs in to S3", async () => {
    const result = okSchema.parse(await call("storage/testAdapter", { adapterId: "storage-s3.s3" }));
    expectThat(result.ok, text(result));
  });
  start("a trusted certificate is still trusted", async () => {
    const result = text(await call("outbound-proxy/testTlsHost", { host: UPSTREAM_HOST, port: candidate.https.port }));
    expectThat(result.includes('"validates":true'), result.slice(0, 600));
  });
  const mirror = start("a mirror is still used, with its credentials", async () => {
    const result = text(await call("outbound-proxy/testMirrorRule", { ruleId: "models" }));
    expectThat(result.includes('"sendsCredentials":true') && result.includes('"status":200'), result);
  });
  start("the voice installed on the candidate speaks, without a new download", async () => {
    const downloads = candidate.mirrored.length;
    // The new container fetches the voice from the shared storage right after it starts.
    let audio = "";
    await eventually({
      what: "the voice speaks",
      check: async () => {
        ({ audioBase64: audio } = z
          .object({ audioBase64: z.string() })
          .loose()
          .parse(await call("voice/previewSpeech", { entryId: "kitten", text: "The ledger is down." })));
        return true;
      },
    });
    expectThat(audio.length > 4000, `only ${audio.length} characters of audio`);
    expectThat(candidate.mirrored.length === downloads, `downloaded ${candidate.mirrored.slice(downloads).join(", ")}`);
  }, [mirror]);
  start("the own speech server is still reached with its key", async () => {
    const spoken = candidate.spoken.length;
    const result = okSchema.parse(await call("voice/testSpeechServer", { entryId: "openai-compatible-server" }));
    expectThat(result.ok && candidate.spoken.length > spoken, text(result));
  });
  start("a call flow of the candidate is valid and can be previewed", async () => {
    const { graph } = z.object({ graph: z.unknown() }).loose().parse(await call("voice/getCallFlow", { id: ids.callFlow }));
    const validation = text(await call("voice/validateFlow", { graph }));
    expectThat(!validation.includes('"severity":"error"') && !validation.includes('"valid":false'), validation);
    const preview = text(await call("voice/previewFlow", { graph, locale: "en" }));
    expectThat(preview.includes("Checkstack calls about"), preview.slice(0, 600));
  });

  // --- Checks -------------------------------------------------------------------------------------
  const runsHealthy = ({ configurationId, needle = "" }: { configurationId?: string; needle?: string }): Promise<void> =>
    eventually({
      what: "a healthy run after the upgrade",
      timeoutMs: 150_000,
      check: async () => {
        const { runs } = z
          .object({ runs: z.array(z.object({ status: z.string(), timestamp: z.string() }).loose()) })
          .loose()
          .parse(await call("healthcheck/getDetailedHistory", { systemId: ids.ledger, configurationId, limit: 3, sortOrder: "desc" }));
        const fresh = runs.filter((run) => Date.parse(run.timestamp) > upgradedAt);
        const bad = fresh.find((run) => run.status !== "healthy");
        if (bad) throw new Error(`a run turned ${bad.status}: ${text(bad).slice(0, 900)}`);
        return fresh.length > 0 && text(fresh).includes(needle);
      },
    });
  const grouped = start("grouped assertions keep judging", () => runsHealthy({ configurationId: ids.ledgerCheck }));
  start("a multi-step HTTP check logs in with its secret", () => runsHealthy({ configurationId: ids.flowCheck, needle: "orders" }));
  if (browser) {
    start("a browser check signs in with its secret", () => runsHealthy({ configurationId: ids.browserCheck }));
  }
  start("the ping address in a crontab still answers", async () => {
    for (const suffix of ["/start", ""]) {
      const response = await fetch(`${baseUrl}${seeded.pushPath}${suffix}`, { method: "POST" });
      expectThat(response.ok, `${response.status} ${await response.text()}`);
    }
    await eventually({
      what: "the ping",
      check: async () => {
        const { endpoints } = z
          .object({ endpoints: z.array(z.object({ lastPingAt: z.string().nullable(), state: z.string() }).loose()) })
          .loose()
          .parse(await call("healthcheck-push/listEndpoints", { configId: ids.pushCheck, systemId: ids.ledger }));
        return endpoints.some((row) => Date.parse(row.lastPingAt ?? "") > upgradedAt - 1000 && row.state === "ok");
      },
    });
  });

  // --- On-call ---------------------------------------------------------------------------------------
  const pageOf = async (pageId: string | undefined) => {
    const { page } = z
      .object({ page: z.object({ status: z.string(), currentLevel: z.number() }).loose() })
      .loose()
      .parse(await call("oncall/getPage", { pageId }));
    return page;
  };
  const escalated = start("a page nobody answered goes on to the next level", async () => {
    await eventually({
      what: "the page of the second level",
      timeoutMs: 240_000,
      check: async () => {
        const page = await pageOf(ids.escalatingPage);
        if (page.currentLevel < 1) throw new Error(`still at level ${page.currentLevel} (${page.status})`);
        return hooksTo(RESPONDER_HOOK).some((body) => body.includes("Billing"));
      },
    });
    // Shows a timer that was lost over the upgrade: its level lasts a minute.
    const { events } = z
      .object({ events: z.array(z.object({ type: z.string(), at: z.string() }).loose()) })
      .loose()
      .parse(await call("oncall/getPage", { pageId: ids.escalatingPage }));
    const at = (type: string): number => Date.parse(events.find((event) => event.type === type)?.at ?? "");
    console.log(`   the page escalated ${((at("escalated") - at("opened")) / 1000).toFixed(0)} s after it was opened`);
    // Due after its minute, or as soon as the new release is there.
    const late = at("escalated") - Math.max(at("opened") + 60_000, upgradedAt);
    expectThat(late < 30_000, `it escalated ${(late / 1000).toFixed(0)} s after it was due and the new release ran`);
  });
  const acknowledged = start("open pages can be acknowledged and resolved", async () => {
    const responder = await signIn({ baseUrl, email: RESPONDER.email, password: RESPONDER.password });
    await responder.call({ path: "oncall/v1/acknowledgePage", input: { pageId: ids.escalatingPage, systemId: ids.billing, via: "ui" } });
    const acknowledged = await pageOf(ids.escalatingPage);
    expectThat(acknowledged.status === "acknowledged", `it is ${acknowledged.status}`);
    await call("oncall/resolvePage", { pageId: ids.acknowledgedPage, systemId: ids.ledger });
    const resolved = await pageOf(ids.acknowledgedPage);
    expectThat(resolved.status === "resolved", `it is ${resolved.status}`);
  }, [escalated]);
  start("an external on-call tool still answers with its key", async () => {
    const result = okSchema.parse(await call("oncall/testScheduleProvider", { providerId: "oncall-goalert.goalert", connectionId: ids.goalert }));
    expectThat(result.ok, text(result));
    const shifts = text(
      await call("oncall/listShifts", { scheduleId: ids.goalertSchedule, from: new Date(Date.now() - 3_600_000), to: new Date(Date.now() + 3_600_000) }),
    );
    expectThat(shifts.includes(ids.admin ?? "-"), `the mapped person is not on call: ${shifts.slice(0, 500)}`);
  });

  // --- Problems ------------------------------------------------------------------------------------------
  // It takes the ledger down, so the checks that want it healthy go first.
  const closed = start("an open problem closes when its check recovers, and the automation and the team hear it", async () => {
    const heard = hooksTo("/hook/ledger-automation").length;
    const told = hooksTo(TEAM_HOOK).length;
    const billingRecovers = async (): Promise<void> => {
      candidate.setDown({ path: "/billing", down: false });
      await eventually({
        what: "the problem closing",
        timeoutMs: 240_000,
        check: async () => text(await call("problems/getProblem", { id: ids.openProblem })).includes('"state":"closed"'),
      });
      await eventually({
        what: "the message of the automation",
        // The ledger goes down meanwhile; only the message about Billing counts.
        check: async () =>
          hooksTo("/hook/ledger-automation")
            .slice(heard)
            .some((body) => body.includes('"trigger":"closed"') && body.includes("Billing")),
      });
    };
    const ledgerFails = async (): Promise<void> => {
      candidate.setDown({ path: "/ledger", down: true });
      try {
        await eventually({
          what: "a message in the team channel",
          timeoutMs: 180_000,
          check: async () => hooksTo(TEAM_HOOK).slice(told).some((body) => body.includes("Ledger")),
        });
      } finally {
        candidate.setDown({ path: "/ledger", down: false });
      }
    };
    const results = await Promise.allSettled([billingRecovers(), ledgerFails()]);
    const failed = results.find((result) => result.status === "rejected");
    if (failed) throw failed.reason;
  }, [acknowledged, grouped, wall]);

  // --- Backstage, embeds, dashboards ------------------------------------------------------------------------
  const imported = start("the Backstage import and team sync find what they made", async () => {
    const sync = text(await call("backstage/previewTeamSync", { providerId: ids.backstage }));
    expectThat(sync.includes('"action":"update"') && !sync.includes('"action":"create"'), sync);
    await call("gitops/triggerSync", { providerId: ids.backstage });
    const systems = text(await call("catalog/listSystems", {}));
    expectThat(systems.split('"name":"ledger-api"').length === 2, `not exactly one imported system: ${systems.slice(0, 600)}`);
  }, [closed]);
  start("an embedded widget answers for a linked entity", async () => {
    const widgets = text(await call("embed/listWidgets", { surface: "entity-section", entityRef: "component:default/ledger-api" }));
    expectThat(widgets.includes("problems.openSection") && !widgets.includes('"id":"slo.burn"'), widgets.slice(0, 600));
    const data = text(await call("embed/resolveWidgetData", { entityRef: "component:default/ledger-api", widgetId: "problems.openSection" }));
    expectThat(data.includes('"open"'), data.slice(0, 600));
  }, [imported]);
  start("a public dashboard is still published", async () => {
    expectThat(text(await call("dashboards/getPublishedDashboard", { id: ids.board })).includes("Ledger board"), "it is gone");
  });
  start("a run that was waiting during the upgrade goes on, once", async () => {
    await eventually({
      what: "the step after the delay",
      timeoutMs: 240_000,
      check: async () => hooksTo(WAITED_CANDIDATE_HOOK).length > 0,
    });
    // The step's webhook arrives a moment before the run is recorded as done.
    await eventually({
      what: "the run finishing",
      check: async () => {
        const runs = text(await call("automation/listRuns", { automationId: ids.waitingAutomation, limit: 5 }));
        expectThat(runs.includes('"status":"success"'), runs.slice(0, 900));
        return true;
      },
    });
    expectThat(hooksTo(WAITED_CANDIDATE_HOOK).length === 1, `it ran ${hooksTo(WAITED_CANDIDATE_HOOK).length} times`);
  }, rest());
  await done();
}
