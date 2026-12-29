import { describe, expect, it } from "bun:test";
import path from "node:path";

/**
 * Runs in a process of its own: reading such a reply used to loop forever, and
 * a blocked event loop would take the test runner (and its timeouts) with it.
 */
async function probeWithReply({ replyHex }: { replyHex: string }): Promise<string> {
  const script = `
    import dgram from "node:dgram";
    import { createSnmpSession } from ${JSON.stringify(path.join(import.meta.dir, "snmp-session.ts"))};
    import { snmpConfigSchema } from ${JSON.stringify(path.join(import.meta.dir, "schemas.ts"))};
    const agent = dgram.createSocket("udp4");
    agent.on("message", (_, peer) =>
      agent.send(Buffer.from("${replyHex}", "hex"), peer.port, peer.address));
    await new Promise((resolve) => agent.bind(0, "127.0.0.1", resolve));
    const session = createSnmpSession({ config: snmpConfigSchema.parse({
      host: "127.0.0.1", port: agent.address().port, version: "2c", community: "public", timeout: 300,
    }) });
    const outcome = await session.get("1.3.6.1.2.1.1.1.0").then(() => "answered", (error) => error.message);
    console.log(outcome);
    session.close();
    agent.close();
  `;
  const child = Bun.spawn([process.execPath, "-e", script], {
    stdout: "pipe",
    stderr: "inherit",
    timeout: 8000,
    killSignal: "SIGKILL",
  });
  return (await new Response(child.stdout).text()).trim();
}

describe("a malformed SNMP reply", () => {
  it.each([
    ["an OID longer than the packet", "30160201010400a20f0201000201000201003004300206"],
    ["an empty varbind", "30140201010400a20d020100020100020100300230 00".replaceAll(" ", "")],
    ["a truncated header", "3016"],
  ])("ends in a timeout, not in a blocked process: %s", async (_name, replyHex) => {
    expect(await probeWithReply({ replyHex })).toBe("Request timed out");
  }, 15_000);
});
