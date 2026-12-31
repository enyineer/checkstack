import { describe, expect, test } from "bun:test";
import { buildPushSnippets } from "./snippets";
import { PUSH_TOKEN_PLACEHOLDER, buildPushUrl, isPushTokenShape } from "./token";

const TOKEN = "AbCdEfGhIjKlMnOpQrStUv";

describe("isPushTokenShape", () => {
  test("accepts exactly 22 base64url characters", () => {
    expect(isPushTokenShape(TOKEN)).toBe(true);
    expect(isPushTokenShape("a-b_c-d_e-f_g-h_i-j_k-")).toBe(true);
  });
  test("rejects every other shape (so a bad token never reaches the database)", () => {
    for (const bad of ["", "start", "fail", "x".repeat(21), "x".repeat(23), `${TOKEN}=`, "a b c d e f g h i j k l"]) {
      expect(isPushTokenShape(bad)).toBe(false);
    }
  });
});

describe("buildPushUrl", () => {
  test("joins origin, mount, token and action", () => {
    expect(buildPushUrl({ origin: "https://cs.example.com/", token: TOKEN })).toBe(
      `https://cs.example.com/api/push/${TOKEN}`,
    );
    expect(buildPushUrl({ origin: "https://cs.example.com", token: TOKEN, action: "fail" })).toBe(
      `https://cs.example.com/api/push/${TOKEN}/fail`,
    );
  });
});

describe("buildPushSnippets", () => {
  test("renders the real token when one is given", () => {
    for (const snippet of buildPushSnippets({ origin: "https://cs.example.com", token: TOKEN })) {
      expect(snippet.code).toContain(TOKEN);
      expect(snippet.code).not.toContain(PUSH_TOKEN_PLACEHOLDER);
    }
  });

  test("renders a visible placeholder when the token is not retrievable", () => {
    for (const snippet of buildPushSnippets({ origin: "https://cs.example.com" })) {
      expect(snippet.code).toContain(PUSH_TOKEN_PLACEHOLDER);
    }
  });

  test("offers curl, crontab, systemd and PowerShell", () => {
    expect(buildPushSnippets({ origin: "https://x" }).map((s) => s.id)).toEqual([
      "curl",
      "cron",
      "systemd",
      "powershell",
    ]);
  });

  test("adds the start ping when a start ping is expected", () => {
    const withStart = buildPushSnippets({ origin: "https://x", token: TOKEN, expectStartPing: true });
    const without = buildPushSnippets({ origin: "https://x", token: TOKEN });
    for (const snippet of withStart) expect(snippet.code).toContain("/start");
    expect(without.find((s) => s.id === "cron")?.code).not.toContain("/start");
  });

  test("every curl call has a hard timeout and retries so an outage never hangs the job", () => {
    for (const snippet of buildPushSnippets({ origin: "https://x", token: TOKEN }).filter((s) =>
      ["curl", "cron", "systemd"].includes(s.id),
    )) {
      expect(snippet.code).toContain("-m 10");
      expect(snippet.code).toContain("--retry 3");
    }
  });

  test("escapes the systemd variable so the shell, not systemd, expands it", () => {
    const systemd = buildPushSnippets({ origin: "https://x", token: TOKEN }).find(
      (s) => s.id === "systemd",
    );
    expect(systemd?.code).toContain("$$SERVICE_RESULT");
  });

  test("never uses an em-dash", () => {
    for (const snippet of buildPushSnippets({ origin: "https://x", token: TOKEN })) {
      expect(snippet.code + snippet.description).not.toContain("—");
    }
  });
});
