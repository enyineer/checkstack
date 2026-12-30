import { describe, expect, it } from "bun:test";
import { createInMemoryProblems } from "@checkstack/problems-backend/testing";
import {
  canReadProblemOfKind,
  normalizeStory,
  staticGateFacts,
} from "@checkstack/problems-common";
import { createMockLogger } from "@checkstack/test-utils-backend";
import {
  measuredValueText,
  resolveStoredText,
  Versioned,
} from "@checkstack/common";
import type {
  PhoneConnectionTestOutcome,
  VoiceProvider,
} from "@checkstack/voice-backend-api";
import {
  phoneProviderAlertType,
  phoneProviderProblem,
  voiceAccess,
} from "@checkstack/voice-common";
import { z } from "zod";
import { buildPhoneProviderDispatch, wholeSentences } from "./problems";
import { HEALTHY_STATE, type ProviderHealthState } from "./provider-health";
import type { ProviderHealthStore } from "./provider-health-store";
import { CONFIRM_DELAY_MS, createProviderMonitor } from "./provider-monitor";

const MIN = 60_000;

function memoryStore(): ProviderHealthStore {
  const rows = new Map<string, ProviderHealthState>();
  return {
    read: async ({ providerId }) => rows.get(providerId) ?? HEALTHY_STATE,
    update: async ({ providerId, change }) => {
      const { state, result } = change(rows.get(providerId) ?? HEALTHY_STATE);
      rows.set(providerId, state);
      return result;
    },
  };
}

const ok: PhoneConnectionTestOutcome = {
  ok: true,
  checked: "sign-in",
  message: "fine",
};
const unreachable: PhoneConnectionTestOutcome = {
  ok: false,
  message: "no answer",
  failure: {
    cause: "provider",
    stage: "reach",
    message: "The phone provider does not answer.",
  },
};
const rejected: PhoneConnectionTestOutcome = {
  ok: false,
  message: "rejected",
  failure: {
    cause: "provider",
    stage: "sign-in",
    message: "The sign-in was rejected.",
  },
};

function harness() {
  const sent: Array<ReturnType<typeof buildPhoneProviderDispatch>> = [];
  const sim = createInMemoryProblems({
    kind: phoneProviderProblem,
    notify: async (context) =>
      void sent.push(buildPhoneProviderDispatch({ context })),
    defaultFollowerUserIds: ["admin-1"],
  });
  const world = {
    active: "sip" as string | undefined,
    configured: true,
    answers: [] as PhoneConnectionTestOutcome[],
    answer: ok as PhoneConnectionTestOutcome,
    probed: [] as string[],
    waits: [] as number[],
    live: false,
    voice: undefined as string | undefined,
  };
  const provider = (id: string): VoiceProvider => ({
    id,
    label: "Test trunk",
    capabilities: { usesPlatformSpeech: true },
    config: new Versioned({
      version: 1,
      schema: z.record(z.string(), z.unknown()),
    }),
    placeCall: async () => {},
    testConnection: async ({ to }) => {
      world.probed.push(to);
      return world.answers.shift() ?? world.answer;
    },
  });
  const monitor = createProviderMonitor({
    store: memoryStore(),
    problems: sim.handle,
    providers: { get: (id) => provider(id) },
    providerConfig: {
      getActiveId: async () => world.active,
      isConfigured: async () => world.configured,
      resolve: async () => ({}),
    },
    voiceProblem: async () => world.voice,
    hasLiveCall: async () => world.live,
    logger: createMockLogger(),
    now: () => sim.date(),
    wait: async (ms) => void world.waits.push(ms),
  });
  const scheduled = () => monitor.check({ trigger: "scheduled" });
  return { sim, sent, world, monitor, scheduled };
}

describe("phone provider monitor", () => {
  it("probes without a destination, so no phone rings", async () => {
    const { world, scheduled, sim } = harness();
    await scheduled();
    expect(world.probed).toEqual([""]);
    expect(sim.problems()).toHaveLength(0);
  });

  it("does nothing while no provider is active", async () => {
    const { world, scheduled, sim } = harness();
    world.active = undefined;
    await scheduled();
    expect(world.probed).toEqual([]);
    expect(sim.problems()).toHaveLength(0);
  });

  it("confirms a failed check once before it opens", async () => {
    const { world, scheduled, sim } = harness();
    world.answers = [unreachable];
    await scheduled();
    expect(world.waits).toEqual([CONFIRM_DELAY_MS]);
    expect(sim.problems()).toHaveLength(0);

    world.answer = unreachable;
    await scheduled();
    expect(sim.problems()[0]!.state).toBe("open");
  });

  it("opens, tells the administrators and closes when the provider answers again", async () => {
    const { world, scheduled, sim, sent } = harness();
    world.answer = unreachable;
    await scheduled();
    expect(sent[0]!.alertTypeId).toBe(phoneProviderAlertType.id);
    expect(sent[0]!.defaultFollowerUserIds).toEqual(["admin-1"]);
    expect(sent[0]!.title).toBe("Phone calls are not working");
    expect(sent[0]!.body).toContain("other channels still work");
    world.answer = ok;
    await sim.advance(5 * MIN);
    await scheduled();
    await sim.advance(MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
    expect(sent.at(-1)!.title).toBe("Phone calls work again");
  });

  it("backs off after a rejected sign-in and tries again at once when the settings are saved", async () => {
    const { world, scheduled, sim, monitor } = harness();
    world.answer = rejected;
    await scheduled();
    // Not repeated: each try counts toward locking the account.
    expect(world.probed).toHaveLength(1);
    expect(world.waits).toEqual([]);
    await sim.advance(4 * MIN);
    await scheduled();
    expect(world.probed).toHaveLength(1);
    await sim.advance(MIN);
    await scheduled();
    expect(world.probed).toHaveLength(2);
    // Now 15 minutes.
    await sim.advance(10 * MIN);
    await scheduled();
    expect(world.probed).toHaveLength(2);

    world.answer = ok;
    await monitor.check({ trigger: "settings" });
    expect(world.probed).toHaveLength(3);
    await sim.advance(MIN);
    expect(sim.problems()[0]!.state).toBe("closed");
  });

  it("leaves a provider with a running call alone", async () => {
    const { world, scheduled } = harness();
    world.live = true;
    await scheduled();
    expect(world.probed).toEqual([]);
  });

  it("reports an incomplete setup and a missing voice without asking the provider", async () => {
    const { world, scheduled, sim } = harness();
    world.voice = "No voice is ready.";
    await scheduled();
    expect(world.probed).toEqual([]);
    expect(sim.snapshots()[0]!.evidenceLatest).toMatchObject({
      stage: "setup",
    });
  });

  it("closes the problem of a replaced or deactivated provider", async () => {
    const { world, scheduled, sim } = harness();
    world.answer = unreachable;
    await scheduled();
    world.active = undefined;
    await scheduled();
    expect(sim.problems()[0]!.state).toBe("closed");
  });

  it("opens from a failed alert call at once and counts it in the story", async () => {
    const { monitor, sim } = harness();
    await monitor.observe({
      providerId: "sip",
      observation: {
        at: sim.date(),
        source: "call",
        ok: false,
        failure: {
          cause: "provider",
          stage: "call",
          message: "The provider refused the call.",
        },
        alertId: "n1",
        destination: "+15550001",
      },
    });
    const problem = sim.snapshots()[0]!;
    const story = normalizeStory({ story: problem.story });
    expect(resolveStoredText(story.headline)).toBe(
      "The phone provider refuses calls",
    );
    const group = story.findings[0]!;
    expect(resolveStoredText(group.symptom)).toBe(
      "On-call alerts can't reach people by phone; other channels still work",
    );
    const item = group.items[0]!;
    expect(resolveStoredText(item.label)).toBe("Test trunk");
    expect(
      item.facts.map((fact) => [
        resolveStoredText(fact.field),
        measuredValueText({ value: fact.value }),
      ]),
    ).toEqual([
      ["What went wrong", "The provider refused the call."],
      ["Alert calls that failed", "1 call"],
    ]);
    expect(story.links.map((link) => link.namespace)).toContain("voice");
    expect(await monitor.status()).toMatchObject({
      failedAlertCalls: 1,
      problemId: problem.id,
    });
  });

  it("ignores calls of a provider that is no longer active", async () => {
    const { monitor, sim } = harness();
    await monitor.observe({
      providerId: "twilio",
      observation: {
        at: sim.date(),
        source: "call",
        ok: false,
        failure: { cause: "provider", stage: "reach", message: "x" },
      },
    });
    expect(sim.problems()).toHaveLength(0);
  });

  it("is readable only by whoever may manage the phone provider", () => {
    const read = (rules: Parameters<typeof staticGateFacts>[0]) =>
      canReadProblemOfKind({
        kind: phoneProviderProblem,
        key: { providerId: "sip" },
        facts: staticGateFacts(rules),
      });
    expect(read({ rules: [voiceAccess.provider] })).toBe(true);
    expect(read({ rules: [voiceAccess.callFlow.manage] })).toBe(false);
    expect(read({})).toBe(false);
    expect(phoneProviderProblem.defaultFollowers).toBe("gate-rule-holders");
  });
});

describe("wholeSentences", () => {
  it("keeps the whole sentences that fit a story fact", () => {
    const advice = `${"word ".repeat(50)}.`;
    expect(
      wholeSentences(
        `There is no address for sip.invalid. Check it. ${advice}`,
      ),
    ).toBe("There is no address for sip.invalid. Check it.");
    expect(wholeSentences(advice)).toBe(advice);
    expect(wholeSentences("Short.")).toBe("Short.");
  });
});
