/**
 * Guards for the Follow model (notification-common `follows.ts`):
 *
 * 1. Every alert type a plugin defines is registered by a backend. An
 *    unregistered alert type is invisible in every Follow menu and every
 *    `notifyFollowers` call for it fails with NOT_FOUND.
 * 2. Every target a plugin defines is registered (extension point or the
 *    `registerNotificationTarget` RPC), so follows of it can be stored.
 * 3. Every `notifyFollowers` call builds its subjects with
 *    `alertType.about(...)` (or a helper returning them), never a hand-written
 *    `{ targetTypeId, resourceKey }`, so the compiler checks that the alert
 *    type is about that target.
 * 4. Follow state is computed on the server: no plugin besides
 *    notification-frontend calls `getFollowStates` or re-implements the
 *    inherited-state decision (the old bells only checked the system's own
 *    group, so a followed group never showed on its systems).
 * 5. The old subscription API is gone for good.
 * 6. Every target declares `linkOf`, so its rows in Settings > Following
 *    open the followed thing instead of being a dead end.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Glob } from "bun";

const ROOT = path.resolve(import.meta.dir, "..");

function sources({ pattern }: { pattern: string }): Array<{ file: string; source: string }> {
  return [...new Glob(pattern).scanSync({ cwd: ROOT })]
    .filter((file) => !/\.test\.tsx?$|\.stories\.tsx$|\/generated\//.test(file))
    .map((file) => ({ file, source: readFileSync(path.join(ROOT, file), "utf8") }));
}

export function definedNames({
  source,
  helper,
}: {
  source: string;
  helper: "defineAlertType" | "defineNotificationTarget";
}): string[] {
  const re = new RegExp(String.raw`export const (\w+)\s*=\s*${helper}\(`, "g");
  return [...source.matchAll(re)].map((m) => m[1] ?? "");
}

export function handWrittenAbout({ source }: { source: string }): boolean {
  for (const call of source.matchAll(/notifyFollowers\(\{([\s\S]*?)\n\s*\}\)/g)) {
    const about = /about:\s*(\[[\s\S]*?\])/.exec(call[1] ?? "")?.[1] ?? "";
    // A literal subject or a bare followRef() as an element skips the check
    // that the alert type is about that target.
    if (/^\[\s*(\{|followRef\()/.test(about) || /,\s*(\{\s*targetTypeId|followRef\()/.test(about)) {
      return true;
    }
  }
  return false;
}

const commons = sources({ pattern: "{core,plugins}/*-common/src/**/*.ts" });
const backends = sources({ pattern: "{core,plugins}/*-backend/src/**/*.ts" });
const backendText = backends.map((b) => b.source).join("\n");

describe("notification follows", () => {
  it("every alert type is registered by a backend", () => {
    const alertTypes = commons.flatMap(({ source }) =>
      definedNames({ source, helper: "defineAlertType" }),
    );
    expect(alertTypes.length).toBeGreaterThan(0);
    const missing = alertTypes.filter(
      // Directly on the follow extension point, or over RPC
      // (`registerAlertType(alertTypeToRecord(x))`) by a plugin the
      // notification backend depends on.
      (name) =>
        !new RegExp(String.raw`registerAlertType\(\s*(alertTypeToRecord\(\s*)?${name}\b`).test(
          backendText,
        ),
    );
    expect(missing).toEqual([]);
  });

  it("every target is registered by a backend", () => {
    const targets = commons.flatMap(({ source }) =>
      definedNames({ source, helper: "defineNotificationTarget" }),
    );
    expect(targets.length).toBeGreaterThan(0);
    const missing = targets.filter(
      (name) =>
        !new RegExp(String.raw`registerTarget\(\s*${name}\b`).test(backendText) &&
        !new RegExp(String.raw`registerNotificationTarget\([\s\S]{0,400}?\b${name}\b`).test(
          backendText,
        ),
    );
    expect(missing).toEqual([]);
  });

  it("every target links to its page", () => {
    const missing = commons.flatMap(({ file, source }) =>
      [...source.matchAll(/export const (\w+)\s*=\s*defineNotificationTarget\(\{([\s\S]*?)\n\}\);/g)]
        .filter((m) => !/\blinkOf:/.test(m[2] ?? ""))
        .map((m) => `${file}: ${m[1]}`),
    );
    expect(missing).toEqual([]);
  });

  it("notifyFollowers subjects come from alertType.about()", () => {
    const offenders = backends
      .filter(({ file }) => !file.startsWith("core/notification-backend/"))
      .filter(({ source }) => handWrittenAbout({ source }))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("only notification-frontend reads follow state", () => {
    const offenders = sources({ pattern: "{core,plugins}/*-frontend/src/**/*.{ts,tsx}" })
      .filter(({ file }) => !file.startsWith("core/notification-frontend/"))
      .filter(({ source }) => /\.getFollowStates\b|\bdecideFollow\b/.test(source))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("the old subscription API is gone", () => {
    const old =
      /\b(notifyForSubscription|createSubscriptionFactory|defineSubscription|NotificationSubscriptionsManager|BulkSubscriptionStatusProvider|SubscriptionSubControlsSlot|resolveSubscriptionInheritance|getMySubscriptionStatus)\b/;
    const offenders = sources({ pattern: "{core,plugins}/*/src/**/*.{ts,tsx}" })
      .filter(({ source }) => old.test(source))
      .map(({ file }) => file)
      // Answers 0.x API clients that still call the old procedure names.
      .filter((file) => file !== "core/notification-backend/src/legacy-api.ts");
    expect(offenders).toEqual([]);
  });

  it("recognises the patterns", () => {
    expect(
      definedNames({
        source: "export const fooAlertType = defineAlertType({",
        helper: "defineAlertType",
      }),
    ).toEqual(["fooAlertType"]);
    expect(
      handWrittenAbout({
        source: `notifyFollowers({\n  alertTypeId: x,\n  about: [{ targetTypeId: "a", resourceKey: "b" }],\n})`,
      }),
    ).toBe(true);
    expect(
      handWrittenAbout({
        source: `notifyFollowers({\n  alertTypeId: x,\n  about: [followRef(t, "b")],\n})`,
      }),
    ).toBe(true);
    expect(
      handWrittenAbout({
        source: `notifyFollowers({\n  alertTypeId: x,\n  about: [x.about(t, "b", { parents: [followRef(s, "1")] })],\n})`,
      }),
    ).toBe(false);
  });
});
