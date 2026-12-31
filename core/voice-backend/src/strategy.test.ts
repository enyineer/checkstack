import { type NotificationSendContext } from "@checkstack/notification-backend-api";
import { describe, expect, it } from "bun:test";
import {
  callIdFor,
  createVoiceStrategy,
  VOICE_STRATEGY_QUALIFIED_ID,
} from "./strategy";
import type { RequestCallInput } from "./call-service";
import { phoneProviderAlertType } from "@checkstack/voice-common";
import { toJsonSchema } from "@checkstack/common";

function setup({ fail }: { fail?: string } = {}) {
  const requests: RequestCallInput[] = [];
  const strategy = createVoiceStrategy({
    callService: {
      requestCall: async (input) => {
        if (fail) throw new Error(fail);
        requests.push(input);
        return { callId: input.callId ?? "random" };
      },
    },
    instanceName: () => "Acme",
  });
  const context = (
    overrides: Partial<
      NotificationSendContext<{ locale: string }, { phoneNumber: string }>
    > = {},
  ): NotificationSendContext<{ locale: string }, { phoneNumber: string }> => ({
    user: { userId: "alice" },
    contact: "+4915123456789",
    notificationId: "n1",
    notification: {
      type: "notification",
      title: "High error rate",
      importance: "critical",
      subjects: [{ kind: "catalog.system", id: "s1", name: "Checkout" }],
      interactive: { acknowledge: { actionId: "handle-1" } },
    },
    strategyConfig: { locale: "en" },
    userConfig: { phoneNumber: "+4915123456789" },
    layoutConfig: undefined,
    logger: console as never,
    ...overrides,
  });
  return { strategy, requests, context };
}

describe("voice notification strategy", () => {
  it("rings only for on-call alerts until its owner says otherwise", () => {
    expect(setup().strategy.defaultFilter).toEqual({
      send: "on-call",
      minImportance: "info",
      includeRecoveries: false,
    });
  });

  it("never announces broken phone calls by a phone call", () => {
    const { strategy } = setup();
    expect(
      strategy.acceptsAlertType?.({ alertType: phoneProviderAlertType.id }),
    ).toBe(false);
    expect(
      strategy.acceptsAlertType?.({ alertType: "healthcheck.failing" }),
    ).toBe(true);
  });

  it("queues a call to the user's number, carrying the acknowledge handle", async () => {
    const { strategy, requests, context } = setup();
    const result = await strategy.send(context() as never);
    expect(result.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      userId: "alice",
      to: "+4915123456789",
      ackActionId: "handle-1",
      strategyQualifiedId: VOICE_STRATEGY_QUALIFIED_ID,
      notificationId: "n1",
      variables: {
        "system.name": "Checkout",
        "problem.title": "High error rate",
        "instance.name": "Acme",
      },
    });
  });

  it("passes the payload's callFlowId on as the requested flow, and none when absent", async () => {
    const { strategy, requests, context } = setup();
    const base = context();
    await strategy.send(
      context({
        notification: { ...base.notification, callFlowId: "flow-escalation" },
      }) as never,
    );
    await strategy.send(context() as never);
    await strategy.send(
      context({
        notification: { ...base.notification, teamId: "team-1" },
      }) as never,
    );
    expect(requests[2]?.teamId).toBe("team-1");
    expect(requests[0]?.requestedFlowId).toBe("flow-escalation");
    expect(requests[1]?.requestedFlowId).toBeUndefined();
  });

  it("uses the same call id for a retried delivery, so it never dials twice", async () => {
    const { strategy, requests, context } = setup();
    await strategy.send(context() as never);
    await strategy.send(context() as never);
    expect(requests[0]?.callId).toBe(requests[1]?.callId);
    expect(callIdFor({ notificationId: "n1", userId: "alice" })).not.toBe(
      callIdFor({ notificationId: "n1", userId: "bob" }),
    );
    expect(
      callIdFor({ notificationId: undefined, userId: "alice" }),
    ).toBeUndefined();
  });

  it("fails without a number and reports a placement error instead of throwing", async () => {
    const noNumber = setup();
    expect(
      (
        await noNumber.strategy.send(
          noNumber.context({ userConfig: undefined }) as never,
        )
      ).ok,
    ).toBe(false);
    const broken = setup({ fail: "No phone provider is active" });
    const result = await broken.strategy.send(broken.context() as never);
    expect(result).toEqual({
      ok: false,
      error: "Failed to place the call: No phone provider is active",
    });
  });

  it("declares the acknowledge handle so the platform mints one, and has no HTTP surface", async () => {
    const { strategy } = setup();
    expect(
      strategy.interactions?.isEnabled({ strategyConfig: {} }),
    ).toBe(true);
    const response = await strategy.interactions!.handle({} as never);
    expect(response).toEqual({
      kind: "respond",
      response: { status: 404, body: "Not found" },
    });
  });

  it("accepts and normalizes numbers in the user config", () => {
    const { strategy } = setup();
    const schema = strategy.userConfig!.schema;
    expect(schema.parse({ phoneNumber: "+49 151 234-5678" })).toEqual({
      phoneNumber: "+491512345678",
    });
    expect(schema.safeParse({ phoneNumber: "0151 2345678" }).success).toBe(
      false,
    );
    expect(
      schema.safeParse({ phoneNumber: "sip:me@pbx.example.com" }).success,
    ).toBe(true);
  });
});

describe("what a call knows from its alert", () => {
  it("keeps the ids and the zones with the call, for lookups and times", async () => {
    const { strategy, requests, context } = setup();
    const base = context();
    await strategy.send({
      ...base,
      userConfig: {
        phoneNumber: "+4915123456789",
        timeZone: "Europe/Berlin",
      },
      notification: {
        ...base.notification,
        references: [{ kind: "problems.problem", id: "p1" }],
        timeZone: "Europe/London",
      },
    } as never);
    expect(requests[0]!.context).toEqual({
      facts: { system: "s1", problem: "p1" },
      channelTimeZone: "Europe/Berlin",
      scheduleTimeZone: "Europe/London",
    });
    expect(JSON.stringify(requests[0]!.variables)).not.toContain("p1");
  });

  it("offers the zone as an optional, described field of the phone channel", () => {
    const { strategy } = setup();
    const json = toJsonSchema(strategy.userConfig!.schema);
    expect(json).toMatchObject({
      properties: {
        timeZone: {
          title: "Time zone",
          "x-time-zone": true,
          description: expect.stringContaining("IANA"),
        },
      },
      required: ["phoneNumber"],
    });
    const parse = (timeZone?: string) =>
      strategy.userConfig!.schema.safeParse({
        phoneNumber: "+4915123456789",
        ...(timeZone ? { timeZone } : {}),
      }).success;
    expect([parse(), parse("Europe/Berlin"), parse("Mars/Olympus")]).toEqual([
      true,
      true,
      false,
    ]);
  });
});
