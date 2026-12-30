import { test, expect } from "@checkstack/test-utils-frontend/playwright";
import type { APIRequestContext } from "@playwright/test";
import { createSocket, type Socket } from "node:dgram";
import { ADMIN_STORAGE_STATE } from "./support/auth";

/**
 * A SIP provider that cannot be reached is reported as a problem before any
 * alert call fails: the check after saving opens it, the problem page and the
 * provider settings say why, and saving a trunk that answers closes it. The
 * trunk is a tiny one in this process; no phone network is involved.
 *
 * It changes the active phone provider, so it runs with the global-state specs.
 */

const PROBLEM = "Phone calls are not working";
/** A reserved name that never resolves. */
const NOWHERE = "sip.invalid";

async function orpc<T>({
  request,
  plugin,
  proc,
  input,
}: {
  request: APIRequestContext;
  plugin: string;
  proc: string;
  input?: unknown;
}): Promise<T> {
  const res = await request.post(`/api/${plugin}/${proc}`, {
    data: { json: input ?? {} },
  });
  const text = await res.text();
  expect(
    res.ok(),
    `${plugin}.${proc} failed: HTTP ${res.status()} ${text}`,
  ).toBeTruthy();
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return (body.json ?? body) as T;
}

interface Health {
  broken?: { reason: string; problemId?: string };
}

/** The smallest trunk the check accepts: it answers 200 to whatever is sent. */
async function startTrunk(): Promise<{ socket: Socket; port: number }> {
  const socket = createSocket("udp4");
  socket.on("message", (data, from) => {
    const echoed = data
      .toString("utf8")
      .split("\r\n")
      .filter((line) => /^(via|from|to|call-id|cseq):/i.test(line))
      .map((line) => (/^to:/i.test(line) ? `${line};tag=e2e` : line));
    const answer = ["SIP/2.0 200 OK", ...echoed, "Content-Length: 0", "", ""];
    socket.send(answer.join("\r\n"), from.port, from.address);
  });
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  return { socket, port: socket.address().port };
}

let trunk: Awaited<ReturnType<typeof startTrunk>> | undefined;
let speechServer: string | undefined;
test.afterAll(async ({ playwright, baseURL }) => {
  trunk?.socket.close();
  // Leave calls as the other specs set them up, and no speech server behind.
  const request = await playwright.request.newContext({
    baseURL,
    storageState: ADMIN_STORAGE_STATE,
  });
  await orpc({
    request,
    plugin: "voice",
    proc: "setProviderConfig",
    input: { providerId: "voice.fake", config: { script: "1" } },
  });
  await orpc({
    request,
    plugin: "voice",
    proc: "setActiveProvider",
    input: { providerId: "voice.fake" },
  });
  if (speechServer !== undefined) {
    await orpc({
      request,
      plugin: "voice",
      proc: "uninstallSpeechEntry",
      input: { entryId: speechServer },
    });
  }
  await request.dispose();
});

test("an unreachable phone provider is a problem until a working one is saved", async ({
  page,
  request,
}) => {
  // The problem opens after a confirming check, half a minute after the first.
  test.setTimeout(180_000);
  const save = ({ host, port }: { host: string; port: number }) =>
    orpc({
      request,
      plugin: "voice",
      proc: "setProviderConfig",
      input: {
        providerId: "voice-sip.sip",
        config: { host, port, fromNumber: "+4930123456" },
      },
    });
  const health = () =>
    orpc<Health>({ request, plugin: "voice", proc: "getProviderHealth" });

  // Checkstack speaks on SIP calls, so activating it needs a voice: a speech
  // server connection is enough, it is not contacted here.
  const library = await orpc<{ entries: Array<{ meta: { id: string } }> }>({
    request,
    plugin: "voice",
    proc: "getSpeechLibrary",
  });
  speechServer = library.entries.find((entry) =>
    entry.meta.id.endsWith("openai-compatible-server"),
  )?.meta.id;
  expect(speechServer, "the self-hosted speech server entry").toBeTruthy();
  await orpc({
    request,
    plugin: "voice",
    proc: "configureSpeechServer",
    input: { entryId: speechServer, baseUrl: "http://127.0.0.1:9/v1" },
  });
  await save({ host: NOWHERE, port: 5060 });
  await orpc({
    request,
    plugin: "voice",
    proc: "setActiveProvider",
    input: { providerId: "voice-sip.sip" },
  });

  const broken = async () => {
    const state = await health();
    return state.broken;
  };
  await expect
    .poll(() => broken().then((state) => state?.problemId), {
      timeout: 90_000,
      intervals: [2000],
    })
    .toBeTruthy();

  await page.goto("/problems", { waitUntil: "domcontentloaded" });
  await page.getByRole("link", { name: PROBLEM }).first().click();
  await expect(
    page.getByText("On-call alerts can't reach people by phone").first(),
  ).toBeVisible();
  await expect(page.getByText(NOWHERE).first()).toBeVisible();

  await page.goto("/settings/voice/provider", {
    waitUntil: "domcontentloaded",
  });
  const notice = page.getByRole("alert").filter({ hasText: PROBLEM });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("button", { name: "Test" })).toBeVisible();
  await notice.getByRole("button", { name: "Test" }).click();
  await expect(notice.getByRole("status")).toBeVisible();

  trunk = await startTrunk();
  await save({ host: "127.0.0.1", port: trunk.port });
  await expect
    .poll(broken, {
      timeout: 60_000,
      intervals: [1000],
    })
    .toBeUndefined();
  await expect(notice).toBeHidden({ timeout: 20_000 });
});
