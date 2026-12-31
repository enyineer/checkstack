import { createRequire } from "node:module";

interface BerReaderPrototype {
  readOID(tag?: number): string | null;
}

/**
 * net-snmp reads the values of a reply in a loop that ends when no OID follows.
 * For an OID that runs past the end of the packet the BER reader returns null
 * WITHOUT moving on, so ONE malformed datagram keeps the event loop busy (and
 * the memory growing) for good, and no timeout can fire. Every round of that
 * loop reads an OID, so a truncated one throws instead: the session reports the
 * packet as invalid and the request times out. This also covers the encrypted
 * part of a v3 reply, which only the library ever sees.
 *
 * Resolved from net-snmp itself, so this is the instance the library uses.
 */
const requireFromSnmp = createRequire(
  createRequire(import.meta.url).resolve("net-snmp"),
);
const { BerReader }: { BerReader: { prototype: BerReaderPrototype } } =
  requireFromSnmp("asn1-ber");
const readOID = BerReader.prototype.readOID;
BerReader.prototype.readOID = function (tag) {
  const oid = readOID.call(this, tag);
  if (oid === null) throw new Error("Malformed SNMP packet: truncated OID");
  return oid;
};
