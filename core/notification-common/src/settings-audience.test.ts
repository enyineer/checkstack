import { describe, expect, it } from "bun:test";
import type { ProcedureMetadata } from "@checkstack/common";
import { notificationContract } from "./rpc-contract";
import {
  notificationRoutingSettingsPage,
  notificationsSettingsPage,
} from "./settings";
import { notificationAccess } from "./access";

type ProcedureMap = Record<string, { "~orpc": { meta: ProcedureMetadata } }>;
const procedures: ProcedureMap = notificationContract;

const procedureOf = ({ tool }: { tool: string }) => {
  const key = tool.replace(/^notification\./, "");
  const proc = procedures[key];
  expect(proc).toBeDefined();
  return proc["~orpc"].meta;
};

describe("notification settings audience split", () => {
  it("personal sections only expose self-service procedures (no global rule)", () => {
    for (const section of notificationsSettingsPage.sections) {
      expect(section.aiTools?.length).toBeGreaterThan(0);
      for (const tool of section.aiTools ?? []) {
        expect(procedureOf({ tool }).access ?? []).toEqual([]);
      }
    }
  });

  it("organization sections only expose notification-admin procedures", () => {
    for (const section of notificationRoutingSettingsPage.sections) {
      expect(section.aiTools?.length).toBeGreaterThan(0);
      for (const tool of section.aiTools ?? []) {
        expect(procedureOf({ tool }).access).toEqual([
          notificationAccess.admin,
        ]);
      }
    }
  });

  it("organization sections are gated by a procedure, never by a hand-passed rule", () => {
    for (const section of notificationRoutingSettingsPage.sections) {
      expect(section.gate && "procedure" in section.gate).toBe(true);
    }
  });
});
