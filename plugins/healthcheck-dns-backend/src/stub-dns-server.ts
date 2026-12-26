import * as dgram from "node:dgram";
import dnsPacket, { type Packet } from "dns-packet";

/**
 * A tiny in-process UDP DNS server for tests that need a header flag CoreDNS
 * cannot produce (a validating resolver's `AD` bit). Answers A queries from a
 * name -> addresses map; everything else is NXDOMAIN.
 */
export async function startStubDnsServer({
  authenticatedData,
  answers,
}: {
  authenticatedData: boolean;
  answers: Record<string, string[]>;
}): Promise<{
  port: number;
  lastQuery: () => { dnssecOk: boolean; recursionDesired: boolean } | undefined;
  close: () => Promise<void>;
}> {
  const socket = dgram.createSocket("udp4");
  let last: { dnssecOk: boolean; recursionDesired: boolean } | undefined;
  socket.on("message", (message, remote) => {
    const query: Packet = dnsPacket.decode(message);
    const question = query.questions?.[0];
    const opt = query.additionals?.find((entry) => entry.type === "OPT");
    const flagsIn = query.flags ?? 0;
    last = {
      dnssecOk: opt?.type === "OPT" && ((opt.flags ?? 0) & dnsPacket.DNSSEC_OK) !== 0,
      recursionDesired: (flagsIn & dnsPacket.RECURSION_DESIRED) !== 0,
    };
    const addresses = question ? (answers[question.name] ?? []) : [];
    const response = dnsPacket.encode({
      type: "response",
      id: query.id,
      flags:
        dnsPacket.RECURSION_DESIRED |
        dnsPacket.RECURSION_AVAILABLE |
        (authenticatedData ? dnsPacket.AUTHENTIC_DATA : 0) |
        (addresses.length === 0 ? 3 : 0),
      questions: query.questions,
      answers: addresses.map((data) => ({
        type: "A" as const,
        name: question?.name ?? "",
        ttl: 60,
        data,
      })),
    });
    socket.send(response, remote.port, remote.address);
  });
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  return {
    port: socket.address().port,
    lastQuery: () => last,
    close: () => new Promise<void>((resolve) => socket.close(() => resolve())),
  };
}
