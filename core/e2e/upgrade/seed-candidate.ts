/**
 * Fills a REAL release candidate through its own API with the features that
 * 0.x does not have: speech, call flows, on-call, problems, multi-step, push
 * and browser checks, storage, the outbound network, Backstage, team channels,
 * embeds and the newer dashboards. It needs nothing from seed-0.149.ts, so it
 * fills both an upgraded instance and one that started on the candidate.
 *
 * Like there, every step must succeed; a failing step is never skipped. At the
 * end it records what the candidate answers (`reads`), which the new release
 * must answer the same.
 */
import { z } from "zod";
import { signIn, type ApiClient } from "./client";
import type { Pod } from "./stack";
import type { Upstream } from "./upstream";
import { BACKSTAGE_TOKEN, FLOW_PASSWORD, GOALERT_KEY, MIRROR_TOKEN, S3, SPEECH_KEY, TEST_APP_PASSWORD } from "./upstream-candidate";

export const RESPONDER = { name: "Rita Responder", email: "rita@example.com", password: "Upgrade-Test-5!" };
export const TEAM_HOOK = "/hook/ledger-team";
export const RESPONDER_HOOK = "/hook/rita";

export const WAITED_CANDIDATE_HOOK = "/hook/waited-candidate";

const idSchema = z.object({ id: z.string() });
const created = (value: unknown): string => idSchema.parse(value).id;
const minute = 60_000;

export interface Read {
  path: string;
  input?: unknown;
  /** Compare only these fields. */
  only?: string[];
  value: unknown;
}

export interface CandidateSeeded {
  adminHeaders: Record<string, string>;
  /** A personal access token issued by the candidate. */
  accessToken: string;
  /** The ping address in somebody's crontab. */
  pushPath: string;
  /** The token in the address of a wall display. */
  wallToken: string;
  ids: Record<string, string>;
  reads: Read[];
}

export interface CandidateFill extends CandidateSeeded {
  /**
   * Starts what is still going on when the upgrade starts: a run that waits and
   * a page nobody answers. Call it last, right before the candidate stops, so
   * both are still ahead of it.
   */
  leaveRunning(): Promise<void>;
}

/** A flow with every kind of node a person can place. */
const callFlow = {
  entryNodeId: "hello",
  nodes: [
    { id: "hello", type: "voice.say", source: "fixed", text: { en: "Checkstack calls about {{system.name}}.", de: "Checkstack ruft an wegen {{system.name}}." }, position: { x: 0, y: 0 } },
    { id: "wait", type: "voice.pause", seconds: 1 },
    {
      id: "ask", type: "voice.listen", prompt: { en: "Say yes to take it, or press 1." }, timeoutSeconds: 6, maxSeconds: 5,
      mode: "keywords", keys: ["1"], maxRetries: 1,
      intents: [{ id: "yes", label: "Yes", phrases: { en: ["yes", "I take it"] } }],
    },
    { id: "menu", type: "voice.keypress", prompt: { en: "Press 1 to acknowledge, 2 to escalate." }, keys: ["1", "2"], timeoutSeconds: 8, maxRetries: 2 },
    { id: "ack", type: "voice.action", action: "acknowledge", confirm: { en: "Thank you." } },
    { id: "next", type: "voice.action", action: "escalate", confirm: { en: "Calling the next person." } },
    { id: "bye", type: "voice.hangup" },
  ],
  edges: [
    { from: { nodeId: "hello", port: "next" }, to: "wait" },
    { from: { nodeId: "wait", port: "next" }, to: "ask" },
    { from: { nodeId: "ask", port: "intent:yes" }, to: "ack" },
    { from: { nodeId: "ask", port: "1" }, to: "ack" },
    { from: { nodeId: "ask", port: "no-answer" }, to: "menu" },
    { from: { nodeId: "ask", port: "not-understood" }, to: "menu" },
    { from: { nodeId: "menu", port: "1" }, to: "ack" },
    { from: { nodeId: "menu", port: "2" }, to: "next" },
    { from: { nodeId: "menu", port: "no-answer" }, to: "bye" },
    { from: { nodeId: "menu", port: "invalid" }, to: "menu" },
  ],
};

async function until<T>({ what, read, timeoutMs = 180_000 }: { what: string; read: () => Promise<T | undefined>; timeoutMs?: number }): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`the candidate never had ${what}`);
    await Bun.sleep(1000);
  }
}

const fullHour = (value: number): string => `${String(value % 24).padStart(2, "0")}:00`;

/** What the candidate answers; the new release must answer the same. */
export function readsOf({ ids }: { ids: Record<string, string> }): Omit<Read, "value">[] {
  const systemId = ids.ledger;
  return [
    { path: "voice/v1/listProviders" },
    { path: "voice/v1/getProviderConfig", input: { providerId: "voice-twilio.twilio" } },
    { path: "voice/v1/getProviderConfig", input: { providerId: "voice-sip.sip" } },
    { path: "voice/v1/getAssistantSettings" },
    { path: "voice/v1/listCallFlows" },
    { path: "voice/v1/getCallFlow", input: { id: ids.callFlow } },
    { path: "voice/v1/listPronunciations" },
    { path: "voice/v1/getSpeechLibrary" },
    { path: "oncall/v1/listSchedules" },
    { path: "oncall/v1/getSchedule", input: { id: ids.schedule } },
    { path: "oncall/v1/getSchedule", input: { id: ids.goalertSchedule } },
    { path: "oncall/v1/listPolicies" },
    { path: "oncall/v1/getPolicy", input: { id: ids.policy } },
    { path: "oncall/v1/listAttachmentsForSchedule", input: { scheduleId: ids.schedule } },
    { path: "oncall/v1/listExternalPeople", input: { scheduleId: ids.goalertSchedule } },
    { path: "oncall/v1/whoIsOnCallForSystem", input: { systemId } },
    { path: "oncall/v1/whoIsOnCallForTeam", input: { teamId: ids.ledgerTeam } },
    { path: "oncall/v1/getPage", input: { pageId: ids.resolvedPage } },
    { path: "oncall/v1/getPage", input: { pageId: ids.acknowledgedPage } },
    { path: "problems/v1/getProblem", input: { id: ids.closedProblem } },
    {
      path: "problems/v1/getProblem",
      input: { id: ids.openProblem },
      // Its evidence moves with every failing run.
      only: ["id", "title", "kindId", "severity", "state", "openedAt", "occurrence", "responderUserId"],
    },
    { path: "problems/v1/getRetentionSettings" },
    { path: "storage/v1/getOverview" },
    { path: "outbound-proxy/v1/getOutboundProxySettings" },
    { path: "outbound-proxy/v1/describeTrustedCertificates" },
    { path: "healthcheck/v1/getConfiguration", input: { id: ids.ledgerCheck } },
    { path: "healthcheck/v1/getConfiguration", input: { id: ids.flowCheck } },
    { path: "healthcheck/v1/getConfiguration", input: { id: ids.pushCheck } },
    { path: "healthcheck/v1/getConfiguration", input: { id: ids.browserCheck } },
    { path: "healthcheck/v1/getSystemAssociations", input: { systemId } },
    { path: "healthcheck-push/v1/listEndpoints", input: { configId: ids.pushCheck, systemId } },
    { path: "backstage/v1/listLinkReview" },
    { path: "backstage/v1/listImportProviders" },
    { path: "gitops/v1/listProviders" },
    { path: "notification/v1/listTeamChannels", input: { teamId: ids.ledgerTeam } },
    { path: "notification/v1/listTeamFollows", input: { teamId: ids.ledgerTeam } },
    { path: "notification/v1/getMyDeliverySchedule" },
    { path: "embed/v1/getSurfaces" },
    { path: "dashboards/v1/listDashboards" },
    { path: "dashboards/v1/getDashboard", input: { id: ids.board } },
    { path: "dashboards/v1/getHomePins" },
    { path: "automation/v1/getAutomation", input: { id: ids.automation } },
    { path: "navigation/v1/listStarred" },
    { path: "triage/v1/listWallLinks" },
    { path: "triage/v1/getHomePreferences" },
    { path: "ai/v1/listSkills" },
    { path: "auth/v1/getRoles" },
    { path: "auth/v1/listPersonalAccessTokens" },
    { path: "secrets/v1/listSecrets" },
    { path: "updates/v1/getUpdatesSettings" },
    { path: "usage-reporting/v1/getStatus" },
  ];
}

export async function seedCandidate({
  pod,
  upstream,
  admin,
}: {
  pod: Pod;
  upstream: Upstream;
  admin: ApiClient;
}): Promise<CandidateFill> {
  const { baseUrl } = pod;
  const { candidate } = upstream;
  const ids: Record<string, string> = {};
  const call = (path: string, input?: unknown): Promise<unknown> => admin.call({ path: path.replace("/", "/v1/"), input });
  const hooksTo = (path: string): string[] => upstream.webhooks.filter((hook) => hook.path === path).map((hook) => hook.body);
  ids.admin = z.object({ id: z.string() }).loose().parse(await call("auth/getCurrentUserProfile")).id;

  // --- Secrets and the outbound network ------------------------------------------
  for (const [name, value] of Object.entries({
    MIRROR_TOKEN,
    FLOW_PASSWORD,
    WEB_PASSWORD: TEST_APP_PASSWORD,
    S3_SECRET: S3.secretAccessKey,
    SPEECH_KEY,
  })) {
    await call("secrets/createSecret", { name, value, ...(name === "MIRROR_TOKEN" ? { rotateEveryDays: 90 } : {}) });
  }
  await call("outbound-proxy/updateOutboundProxySettings", {
    allowDirectFallback: false,
    noProxy: "localhost,.internal.example.com",
    trustedCertificates: [{ id: "corp", name: "Corporate CA", pem: candidate.https.certificatePem }],
    mirrorRules: [
      {
        id: "models",
        name: "Speech models",
        match: "https://huggingface.co/",
        replaceWith: `${upstream.url}/mirror/`,
        credentialsSecretName: "MIRROR_TOKEN",
        credentialsScheme: "bearer",
      },
    ],
  });

  // --- Storage -----------------------------------------------------------------------
  await call("storage/saveAdapterConfig", {
    adapterId: "storage-s3.s3",
    config: {
      endpoint: candidate.s3.url,
      region: "eu-central-1",
      bucket: S3.bucket,
      prefix: "prod/",
      forcePathStyle: true,
      accessKeyId: S3.accessKeyId,
      secretAccessKey: S3.secretAccessKey,
      trustCheckstackCertificates: true,
    },
  });
  await call("storage/selectAdapter", { sizeClass: "large", adapterId: "storage-s3.s3" });

  // --- People ---------------------------------------------------------------------------
  ids.responder = z
    .object({ userId: z.string() })
    .or(idSchema.transform(({ id }) => ({ userId: id })))
    .parse(await call("auth/createCredentialUser", RESPONDER)).userId;
  const responder = await signIn({ baseUrl, email: RESPONDER.email, password: RESPONDER.password });
  ids.ledgerTeam = created(await call("auth/createTeam", { name: "Ledger team", description: "Owns the ledger" }));
  await call("auth/addUserToTeam", { teamId: ids.ledgerTeam, userId: ids.responder });
  await call("auth/createCustomRole", {
    name: "Made on the candidate",
    basePreset: "viewer",
    addedCapabilities: [],
    removedCapabilities: [],
    extraRules: [],
  });
  const access = z.object({ token: z.string() }).loose().parse(await call("auth/createPersonalAccessToken", { name: "laptop", expiresInDays: 90 }));

  // --- Catalog ---------------------------------------------------------------------------
  ids.live = created(await call("catalog/createEnvironment", { name: "Live", metadata: { baseUrl: upstream.url } }));
  ids.ledger = created(await call("catalog/createSystem", { name: "Ledger", description: "Books money", teamId: ids.ledgerTeam }));
  ids.ledgerGroup = created(await call("catalog/createGroup", { name: "Finance" }));
  await call("catalog/addSystemToGroup", { groupId: ids.ledgerGroup, systemId: ids.ledger });
  await call("catalog/setSystemEnvironments", { systemId: ids.ledger, environmentIds: [ids.live] });

  // --- Voice ---------------------------------------------------------------------------------
  await call("voice/setProviderConfig", {
    providerId: "voice-twilio.twilio",
    config: {
      accountSid: `AC${"0a".repeat(16)}`,
      authToken: "twilio-auth-token-of-the-candidate",
      fromNumber: "+14155550100",
      publicBaseUrl: "https://checkstack.example.com",
      ringTimeoutSeconds: 45,
    },
  });
  await call("voice/setProviderConfig", {
    providerId: "voice-sip.sip",
    config: { host: "sip.example.invalid", username: "checkstack", password: "sip-pass", register: false, fromNumber: "+4930123456" },
  });
  ids.callFlow = created(await call("voice/createCallFlow", { name: "Ledger call", graph: callFlow }));
  await call("voice/addPronunciation", { word: "Ledger", kind: "respelling", value: "lej-er" });
  // Installing a voice downloads it: the rest is filled meanwhile.
  const voice = (async (): Promise<void> => {
    await call("voice/configureSpeechServer", {
      entryId: "openai-compatible-server",
      baseUrl: `${upstream.url}/speech/v1`,
      model: "tts-large",
      voice: "nova",
      apiKeySecretId: "SPEECH_KEY",
    });
    await call("voice/installSpeechEntry", { entryId: "kitten", acknowledgeLicense: true });
    await until({
      what: "the installed voice",
      read: async () => {
        const { entries } = z
          .object({ entries: z.array(z.object({ meta: idSchema.loose(), installed: z.boolean() }).loose()) })
          .parse(await call("voice/getSpeechLibrary"));
        return entries.some((entry) => entry.meta.id === "kitten" && entry.installed) || undefined;
      },
      timeoutMs: 300_000,
    });
    await call("voice/setSpeechDefaults", {
      tts: { default: "kitten", byLocale: { de: "openai-compatible-server" } },
      stt: { default: "openai-compatible-server", byLocale: {} },
    });
    await call("voice/setActiveProvider", { providerId: "voice-sip.sip" });
  })();
  // Awaited at the end; this only keeps an early failure from ending the process.
  voice.catch(() => {});

  // --- Checks -----------------------------------------------------------------------------------
  const check = async ({
    key,
    configuration,
    systemId = ids.ledger,
    assign = {},
  }: {
    key: string;
    configuration: Record<string, unknown>;
    systemId?: string;
    assign?: Record<string, unknown>;
  }): Promise<void> => {
    ids[key] = created(await call("healthcheck/createConfiguration", configuration));
    await call("healthcheck/associateSystem", { systemId, body: { configurationId: ids[key], includeLocal: true, ...assign } });
  };
  await check({
    key: "ledgerCheck",
    configuration: {
      name: "Ledger HTTP",
      strategyId: "healthcheck-http.http",
      config: { timeout: 5000 },
      intervalSeconds: 5,
      assignmentDefaults: { recoverySeconds: 60 },
      collectors: [
        {
          id: "col-ledger",
          collectorId: "healthcheck-http.request",
          config: { url: "{{ environment.baseUrl }}/ledger", method: "GET" },
          assertions: [
            { field: "statusCode", operator: "equals", value: 200, severity: "unhealthy" },
            { kind: "group", mode: "any", label: "Up or starting", rules: [
              { field: "body", jsonPath: "$.status", operator: "equals", value: "up" },
              { field: "body", jsonPath: "$.status", operator: "equals", value: "starting" },
            ] },
          ],
        },
      ],
    },
    assign: { stateThresholds: { mode: "consecutive", degraded: { minFailureCount: 1 }, unhealthy: { minFailureCount: 2 } } },
  });
  ids.billing = created(await call("catalog/createSystem", { name: "Billing", teamId: ids.ledgerTeam }));
  await call("catalog/setSystemEnvironments", { systemId: ids.billing, environmentIds: [ids.live] });
  candidate.setDown({ path: "/billing", down: true });
  await check({
    key: "billingCheck",
    systemId: ids.billing,
    configuration: {
      name: "Billing HTTP",
      strategyId: "healthcheck-http.http",
      config: { timeout: 5000 },
      intervalSeconds: 5,
      assignmentDefaults: { recoverySeconds: 60 },
      collectors: [
        {
          id: "col-billing",
          collectorId: "healthcheck-http.request",
          config: { url: "{{ environment.baseUrl }}/billing", method: "GET" },
          assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
        },
      ],
    },
  });
  await check({
    key: "flowCheck",
    configuration: {
      name: "Order flow",
      strategyId: "healthcheck-http.http",
      config: { timeout: 20_000 },
      intervalSeconds: 10,
      collectors: [
        {
          id: "col-flow",
          collectorId: "healthcheck-http.flow",
          config: {
            secretEnv: { PASSWORD: "${{ secrets.FLOW_PASSWORD }}" },
            timeout: 15_000,
            steps: [
              {
                type: "request", id: "login", name: "Log in", method: "POST", url: `${upstream.url}/flow/login`,
                headers: [{ name: "content-type", value: "application/json" }],
                body: '{"password":"${{ env.PASSWORD }}"}',
                extract: [{ from: "jsonPath", expression: "$.token", variable: "token" }],
                assertions: [{ field: "statusCode", operator: "equals", value: 200 }],
              },
              {
                type: "request", id: "orders", name: "Read orders", method: "GET", url: `${upstream.url}/flow/orders`,
                headers: [{ name: "authorization", value: "Bearer ${{ steps.login.token }}" }],
                delayBeforeMs: 50,
                assertions: [{ field: "body", jsonPath: "$.orders[0]", operator: "equals", value: 1 }],
              },
            ],
          },
          assertions: [{ field: "success", operator: "equals", value: true }],
        },
      ],
    },
  });
  await check({
    key: "pushCheck",
    configuration: {
      name: "Nightly backup",
      strategyId: "healthcheck-push.push",
      config: { schedule: "cron", cron: "0 2 * * *", timezone: "Europe/Berlin", graceSeconds: 900, expectStartPing: true, maxRunSeconds: 1800 },
      intervalSeconds: 60,
      collectors: [{ id: "col-push", collectorId: "healthcheck-push.ping", config: {}, assertions: [] }],
    },
  });
  const endpoint = z.object({ path: z.string() }).loose().parse(
    await call("healthcheck-push/createEndpoint", { configId: ids.pushCheck, systemId: ids.ledger, environmentId: ids.live }),
  );
  for (const suffix of ["/start", ""]) {
    const response = await fetch(`${baseUrl}${endpoint.path}${suffix}`, { method: "POST" });
    if (!response.ok) throw new Error(`the ping was refused: ${response.status} ${await response.text()}`);
  }
  await check({
    key: "browserCheck",
    configuration: {
      name: "Sign in with a browser",
      strategyId: "healthcheck-browser.browser",
      config: { timeout: 60_000 },
      intervalSeconds: 30,
      collectors: [
        {
          id: "col-browser",
          collectorId: "healthcheck-browser.flow",
          config: {
            secretEnv: { PASSWORD: "${{ secrets.WEB_PASSWORD }}" },
            steps: [
              { id: "open", type: "goto", url: `${candidate.webApp.url}/login` },
              { id: "mail", type: "fill", target: { label: "Email address" }, value: "monitor@example.com" },
              { id: "pass", type: "fill", target: { label: "Password" }, value: "${{ env.PASSWORD }}" },
              { id: "submit", type: "click", target: { role: "button", name: "Sign in" } },
              { id: "welcome", type: "check", target: { text: "Welcome back" }, matcher: "toBeVisible" },
            ],
          },
          assertions: [{ field: "passed", operator: "equals", value: true }],
        },
      ],
    },
  });

  // --- Channels -------------------------------------------------------------------------------------
  await call("notification/updateDeliveryStrategy", { strategyId: "notification-webhook.webhook", enabled: true, config: { timeoutSeconds: 10 } });
  await responder.call({
    path: "notification/v1/setUserDeliveryPreference",
    input: { strategyId: "notification-webhook.webhook", enabled: true, userConfig: { url: `${upstream.url}${RESPONDER_HOOK}`, signingSecret: "rita-signs" } },
  });
  // Half a day away: messages the checks wait for must not be held back.
  const quietFrom = new Date(Date.now() + 11 * 3_600_000).getUTCHours();
  await call("notification/setMyDeliverySchedule", {
    quietHours: { enabled: true, start: fullHour(quietFrom), end: fullHour(quietFrom + 2), timeZone: "Etc/UTC", criticalBypass: true },
  });
  ids.teamChannel = created(
    await call("notification/createTeamChannel", {
      teamId: ids.ledgerTeam,
      name: "Ledger alerts",
      strategyQualifiedId: "notification-webhook.webhook",
      address: { url: `${upstream.url}${TEAM_HOOK}`, signingSecret: "team-signs" },
    }),
  );
  const challenge = z.object({ challengeId: z.string() }).loose().parse(await call("notification/sendTeamChannelCode", { id: ids.teamChannel }));
  const code = await until({
    what: "the code in the team channel",
    // Creating the channel sent a code too; the newest one counts.
    read: async () => /code is (\d{3}) (\d{3})/.exec(hooksTo(TEAM_HOOK).at(-1) ?? "")?.slice(1).join(""),
    timeoutMs: 30_000,
  });
  await call("notification/confirmTeamChannel", { id: ids.teamChannel, challengeId: challenge.challengeId, code });
  await call("notification/setTeamFollow", {
    teamId: ids.ledgerTeam,
    targetTypeId: "catalog.system",
    resourceKey: ids.ledger,
    label: "Ledger",
    setting: { mode: "follow", alertTypeIds: null, minImportance: "info" },
  });

  // --- On-call -----------------------------------------------------------------------------------------
  const today = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
  ids.schedule = created(
    await call("oncall/createSchedule", {
      name: "Ledger rotation",
      timeZone: "Europe/Berlin",
      teamId: ids.ledgerTeam,
      layers: [
        {
          name: "Primary", participants: [ids.responder], startDate: today, handoffTime: "09:00",
          rotationUnit: "weeks", rotationLength: 1, restrictions: [], simultaneous: false,
        },
      ],
    }),
  );
  await call("oncall/addOverride", {
    scheduleId: ids.schedule,
    userId: ids.admin,
    start: new Date(Date.now() + 7 * 1440 * minute),
    end: new Date(Date.now() + 8 * 1440 * minute),
  });
  ids.policy = created(
    await call("oncall/createPolicy", {
      name: "Ledger escalation",
      teamId: ids.ledgerTeam,
      repeatCount: 2,
      levels: [
        // The shortest there is: the page of leaveRunning escalates after it.
        { targets: [{ kind: "user", id: ids.admin }], timeoutMinutes: 1 },
        { targets: [{ kind: "schedule", id: ids.schedule }], timeoutMinutes: 30, callFlowId: ids.callFlow },
      ],
    }),
  );
  await call("oncall/setSystemAttachment", { systemId: ids.ledger, scheduleId: ids.schedule, policyId: ids.policy });
  await call("oncall/setGroupAttachment", { groupId: ids.ledgerGroup, scheduleId: ids.schedule });
  ids.goalert = created(
    await call("integration/createConnection", {
      providerId: "oncall-goalert.goalert",
      name: "Company GoAlert",
      config: { baseUrl: `${upstream.url}/goalert`, authMode: "apiKey", apiKey: GOALERT_KEY },
    }),
  );
  ids.goalertSchedule = created(
    await call("oncall/createSchedule", {
      name: "GoAlert mirror",
      timeZone: "UTC",
      providerId: "oncall-goalert.goalert",
      providerConfigRef: ids.goalert,
      externalScheduleId: "ga-1",
    }),
  );
  await call("oncall/setExternalUserMapping", { scheduleId: ids.goalertSchedule, externalId: "ga-user", externalName: "Gwen GoAlert", userId: ids.admin });

  // --- Problems: one that closed again, one that is still open ---------------------------------------------
  const problemsOf = async ({ systemId, state }: { systemId: string; state: "open" | "closed" }): Promise<{ id: string }[]> =>
    z
      .object({ problems: z.array(idSchema.loose()) })
      .or(z.object({ items: z.array(idSchema.loose()) }).transform(({ items }) => ({ problems: items })))
      .parse(await call("problems/listProblems", { systemIds: [systemId], kindIds: ["healthcheck.check-failing"], states: [state] })).problems;
  const firstOpen = async ({ systemId }: { systemId: string }): Promise<string | undefined> => {
    const [problem] = await problemsOf({ systemId, state: "open" });
    return problem?.id;
  };
  candidate.setDown({ path: "/ledger", down: true });
  ids.closedProblem = await until({
    what: "an open problem",
    read: () => firstOpen({ systemId: ids.ledger }),
  });
  await call("problems/setProblemResponder", { id: ids.closedProblem, userId: ids.responder });
  ids.resolvedPage = z.object({ pageId: z.string() }).loose().parse(
    await call("oncall/pageSystem", { systemId: ids.ledger, problemId: ids.closedProblem, message: "Look at the ledger" }),
  ).pageId;
  await call("oncall/acknowledgePage", { pageId: ids.resolvedPage, systemId: ids.ledger, via: "ui" });
  await call("oncall/resolvePage", { pageId: ids.resolvedPage, systemId: ids.ledger });
  candidate.setDown({ path: "/ledger", down: false });
  const recovered = until({
    what: "a closed problem",
    read: async () => {
      const closed = await problemsOf({ systemId: ids.ledger, state: "closed" });
      return closed.find(({ id }) => id === ids.closedProblem)?.id;
    },
  });
  recovered.catch(() => {});

  // --- Backstage ------------------------------------------------------------------------------------------------
  ids.backstage = created(
    await call("gitops/createProvider", {
      type: "backstage.import",
      config: {
        target: `${upstream.url}/backstage`,
        displayName: "Backstage (production)",
        authToken: BACKSTAGE_TOKEN,
        namespaces: ["default"],
        kinds: ["component"],
        createTeamPerOwnerGroup: true,
        syncInterval: 60,
        deletionPolicy: "orphan",
      },
    }),
  );
  await call("notification/updateDeliveryStrategy", {
    strategyId: "notification-backstage.backstage",
    enabled: true,
    config: { baseUrl: "https://backstage.example.invalid", token: "bs-token" },
  });
  await call("backstage/confirmIdentityMapping", {
    providerId: ids.backstage,
    method: "directory",
    backstageKey: "metadata.name",
    checkstackProvider: "credential",
    matches: [{ key: "rita", userId: ids.responder, userRef: "user:default/rita" }],
  });
  ids.imported = await until({
    what: "the system imported from Backstage",
    read: async () => {
      const { systems } = z
        .object({ systems: z.array(z.object({ id: z.string(), name: z.string() }).loose()) })
        .parse(await call("catalog/listSystems", {}));
      return systems.find((system) => system.name === "ledger-api")?.id;
    },
  });
  await call("backstage/applyTeamSync", { providerId: ids.backstage });
  await call("backstage/acceptSuggestedLink", { systemId: ids.ledger, entityRef: "component:default/ledger-api", location: "manual" });
  await call("backstage/rejectEntityLink", { systemId: ids.ledger, entityRef: "component:default/other", reason: "Not ours" });
  await call("embed/setSurfaces", {
    entitySection: { enabled: true, disabledWidgetIds: ["slo.burn"] },
    home: { enabled: false, disabledWidgetIds: [] },
  });

  // --- Dashboards, links and preferences ------------------------------------------------------------------------------
  const query = (refId: string, dataSourceId: string, value: Record<string, unknown>): unknown => ({ refId, dataSourceId, systemId: ids.ledger, query: value });
  ids.board = created(
    await call("dashboards/createDashboard", {
      title: "Ledger board",
      visibility: "public",
      tags: ["finance"],
      settings: { timeRange: { from: "now-6h", to: "now" }, refreshSeconds: 60 },
      panels: [
        { id: "sec", type: "dashboards.section", title: "Latency", gridPos: { x: 0, y: 0, w: 24, h: 2 }, options: {} },
        {
          id: "lat", type: "dashboards.timeseries", title: "Latency", gridPos: { x: 0, y: 2, w: 12, h: 8 },
          queries: [query("A", "healthcheck.metrics", { configurationId: ids.ledgerCheck, metric: "latencyAvg" })],
        },
        {
          id: "stat", type: "dashboards.stat", title: "Success rate", gridPos: { x: 12, y: 2, w: 6, h: 4 },
          queries: [query("A", "healthcheck.metrics", { configurationId: ids.ledgerCheck, metric: "successRate" })],
          options: { unit: "percent", reducer: "mean" },
        },
        {
          id: "status", type: "dashboards.status", title: "Checks", gridPos: { x: 18, y: 2, w: 6, h: 8 },
          queries: [query("A", "healthcheck.status", {})],
        },
        { id: "open", type: "dashboards.widget", gridPos: { x: 0, y: 10, w: 24, h: 6 }, options: { widgetId: "maintenance.dashboard.upcoming" } },
      ],
    }),
  );
  // Next to what an upgraded instance already shows on its home page.
  const boards = z.array(idSchema.loose());
  const pins = z.object({ dashboards: boards, globalDashboards: boards }).loose().parse(await call("dashboards/getHomePins"));
  await call("dashboards/setGlobalHomePins", { dashboardIds: [...pins.globalDashboards.map(({ id }) => id), ids.board] });
  await call("dashboards/setMyHomePins", { dashboardIds: [...pins.dashboards.map(({ id }) => id), ids.board] });
  await call("navigation/star", { label: "Ledger", target: { kind: "resource", resourceType: "catalog.system", resourceId: ids.ledger } });
  const wall = z.object({ token: z.string() }).loose().parse(
    await call("triage/createWallLink", { name: "Office TV", scope: { kind: "systems", systemIds: [ids.ledger, ids.billing] }, expiresInDays: 90 }),
  );
  await call("triage/setHomePreferences", { hiddenSections: ["tasks"] });
  await call("ai/createSkill", { name: "Ledger triage", description: "How to look at the ledger", targets: ["chat"], systemPrompt: "Call problems.listProblems first.", tags: ["finance"] });
  await call("updates/updateUpdatesSettings", { enabled: false, releaseLine: "rc", notifyAdmins: false });
  await call("usage-reporting/setLevel", { level: "off" });

  // --- An automation that works on problems --------------------------------------------------------------------------------
  const application = z
    .object({ application: idSchema.loose() })
    .parse(await call("auth/createApplication", { name: "ledger-bot", description: "Runs automations" }));
  ids.application = application.application.id;
  await call("auth/updateApplication", { id: ids.application, roles: ["admin"] });
  ids.automation = created(
    await call("automation/createAutomation", {
      name: "Tell the ledger people",
      runAs: ids.application,
      definition: {
        name: "Tell the ledger people",
        triggers: [
          { id: "opened", event: "automation.problem_opened", target: { systems: [ids.ledger, ids.billing] } },
          { id: "closed", event: "automation.problem_resolved", target: { systems: [ids.ledger, ids.billing] } },
        ],
        actions: [
          {
            id: "hook",
            action: "integration-webhook.send",
            config: { url: `${upstream.url}/hook/ledger-automation`, method: "POST", body: '{"trigger":"{{ trigger.id }}","title":"{{ trigger.payload.title }}"}' },
          },
        ],
      },
    }),
  );

  // --- What is still going on when the upgrade starts ----------------------------------------------------------------------------
  ids.openProblem = await until({
    what: "a problem that stays open",
    read: () => firstOpen({ systemId: ids.billing }),
  });
  const page = async (input: Record<string, unknown>): Promise<string> =>
    z.object({ pageId: z.string() }).loose().parse(await call("oncall/pageSystem", input)).pageId;
  ids.acknowledgedPage = await page({ systemId: ids.ledger, message: "Being handled" });
  await call("oncall/acknowledgePage", { pageId: ids.acknowledgedPage, systemId: ids.ledger, via: "ui" });
  await recovered;
  await voice;
  const reads: Read[] = [];
  for (const read of readsOf({ ids })) reads.push({ ...read, value: await admin.call(read) });
  const leaveRunning = async (): Promise<void> => {
    // A run that waits while the platform is upgraded.
    ids.waitingAutomation = created(
      await call("automation/createAutomation", {
        name: "Look again later",
        runAs: ids.application,
        definition: {
          name: "Look again later",
          triggers: [{ id: "planned", event: "maintenance.created" }],
          actions: [
            { delay: { seconds: 90 } },
            {
              id: "hook",
              action: "integration-webhook.send",
              config: { url: `${upstream.url}${WAITED_CANDIDATE_HOOK}`, method: "POST", body: '{"after":"the delay"}' },
            },
          ],
        },
      }),
    );
    await call("automation/manualRun", { automationId: ids.waitingAutomation, triggerId: "planned", payload: { title: "Planned" } });

    // Billing belongs to the team and its problem is open, so attaching the
    // policy to either pages it at once: the minute at the first level counts
    // from here, which is why this comes last. It ends while the platform is
    // down or already upgraded, and the next level must be paged all the same.
    await call("oncall/setTeamAttachment", { teamId: ids.ledgerTeam, scheduleId: ids.schedule, policyId: ids.policy });
    await call("oncall/setSystemAttachment", { systemId: ids.billing, scheduleId: ids.schedule, policyId: ids.policy });
    ids.escalatingPage = await page({ systemId: ids.billing, problemId: ids.openProblem, message: "Nobody answers" });
    await until({
      what: "the person on call as the responder of the problem",
      read: async () => {
        const { responderUserId } = z
          .object({ responderUserId: z.string().nullable() })
          .loose()
          .parse(await call("problems/getProblem", { id: ids.openProblem }));
        return responderUserId ?? undefined;
      },
    });
    // What these answer changed just now: the schedule is attached to the team
    // and one more system, and the open problem has a responder since it was paged.
    const attachments = new Set(["oncall/v1/listAttachmentsForSchedule", "oncall/v1/whoIsOnCallForTeam"]);
    const changed = reads.filter(
      ({ path, input }) => attachments.has(path) || JSON.stringify(input) === JSON.stringify({ id: ids.openProblem }),
    );
    if (changed.length !== 3) throw new Error(`expected three reads to record again, found ${changed.length}`);
    for (const read of changed) read.value = await admin.call(read);
  };
  return { adminHeaders: admin.headers, accessToken: access.token, pushPath: endpoint.path, wallToken: wall.token, ids, reads, leaveRunning };
}
