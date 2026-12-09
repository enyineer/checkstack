import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { notificationContract } from "./rpc-contract";

type ProcedureMap = Record<string, { "~orpc": { meta: ProcedureMetadata } }>;
const procedures: ProcedureMap = notificationContract;

const EXPECTED_EFFECTS: Record<string, "read" | "mutate" | "destructive"> = {
  "getNotifications": "read",
  "markAsRead": "mutate",
  "deleteNotification": "destructive",
  "subscribe": "mutate",
  "sendTransactional": "mutate",
  "getDeliveryStrategies": "read",
  "getMyDeliverySchedule": "read",
  "setMyDeliverySchedule": "mutate",
  "listMyChatAccounts": "read",
  "unlinkMyChatAccount": "destructive",
};
const EXPECTED_EXCLUDED: string[] = [
  "getDeliveryOAuthUrl",
  "getChatLinkRequest",
  "confirmChatLink",
];

const exposableKeys = Object.keys(procedures).filter((key) =>
  isAiExposureRequired({ userType: procedures[key]["~orpc"].meta.userType }),
);

function aiOf(key: string): AiProcedureExposure | undefined {
  return procedures[key]["~orpc"].meta.ai;
}

describe("notification-common AI exposure", () => {
  it("every user-facing procedure declares ai exposure", () => {
    const missing = exposableKeys.filter((key) => aiOf(key) === undefined);
    expect(missing).toEqual([]);
  });

  for (const [key, effect] of Object.entries(EXPECTED_EFFECTS)) {
    it(`${key} is exposed with effect ${effect}`, () => {
      const ai = aiOf(key);
      expect(ai && "effect" in ai ? ai.effect : undefined).toBe(effect);
    });
  }

  it("only the documented procedures are excluded, each with a reason", () => {
    const excluded = exposableKeys.filter((key) => {
      const ai = aiOf(key);
      return ai !== undefined && "exclude" in ai;
    });
    expect(excluded.toSorted()).toEqual(EXPECTED_EXCLUDED.toSorted());
    for (const key of excluded) {
      const ai = aiOf(key);
      expect(ai && "exclude" in ai ? ai.exclude.length : 0).toBeGreaterThan(20);
    }
  });

  it("descriptions are calm prose with resolvable tool placeholders", () => {
    const known = new Set(
      exposableKeys.map((key) => {
        const ai = aiOf(key);
        return ai && "name" in ai && ai.name
          ? ai.name
          : `notification.${key}`;
      }),
    );
    for (const key of exposableKeys) {
      const ai = aiOf(key);
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        // Placeholders into this plugin must name an exposed procedure.
        if (ref.startsWith("notification.")) expect(known.has(ref)).toBe(true);
      }
    }
  });

  it("no procedure uses coveredBy (no hand-authored tools in this plugin)", () => {
    const covered = exposableKeys.filter((key) => {
      const ai = aiOf(key);
      return ai !== undefined && "coveredBy" in ai;
    });
    expect(covered).toEqual([]);
  });
});
