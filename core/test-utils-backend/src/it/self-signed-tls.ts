import { generateKeyPairSync, randomBytes, sign, X509Certificate } from "node:crypto";
import net from "node:net";

/**
 * A freshly generated self-signed certificate (EC P-256, SHA-256) for in-process
 * TLS servers. Built with `node:crypto` only: the X.509 structure is encoded
 * by hand below because Node can sign but not assemble certificates.
 */
export interface SelfSignedTls {
  /** PEM private key (PKCS#8). */
  key: string;
  /** PEM certificate. */
  cert: string;
  /** Trust anchor for clients: the certificate itself. Pass as `ca` / `trustedCa`. */
  ca: string;
  notBefore: Date;
  notAfter: Date;
  /** SHA-256 fingerprint as Node prints it (`AA:BB:...`). */
  fingerprint256: string;
}

export interface SelfSignedTlsOptions {
  commonName?: string;
  /** DNS names and IP addresses for the subject alternative name. */
  hosts?: string[];
  /** Validity start. Default: one hour ago. Set in the past for an expired cert. */
  notBefore?: Date;
  /** Validity end. Default: `notBefore + validDays`. */
  notAfter?: Date;
  /** Used when `notAfter` is not given. Default 365. */
  validDays?: number;
}

const DER = {
  sequence: 0x30,
  set: 0x31,
  integer: 0x02,
  bitString: 0x03,
  octetString: 0x04,
  oid: 0x06,
  utf8String: 0x0C,
  utcTime: 0x17,
  generalizedTime: 0x18,
  boolean: 0x01,
} as const;

function derLength({ length }: { length: number }): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let rest = length;
  while (rest > 0) {
    bytes.unshift(rest & 0xFF);
    rest >>>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function tlv({ tag, content }: { tag: number; content: Buffer }): Buffer {
  return Buffer.concat([Buffer.from([tag]), derLength({ length: content.length }), content]);
}

function seq(...parts: Buffer[]): Buffer {
  return tlv({ tag: DER.sequence, content: Buffer.concat(parts) });
}

function oid({ dotted }: { dotted: string }): Buffer {
  const parts = dotted.split(".").map(Number);
  const [first = 0, second = 0, ...rest] = parts;
  const body: number[] = [first * 40 + second];
  for (const part of rest) {
    const chunk: number[] = [part & 0x7F];
    let value = Math.floor(part / 128);
    while (value > 0) {
      chunk.unshift((value & 0x7F) | 0x80);
      value = Math.floor(value / 128);
    }
    body.push(...chunk);
  }
  return tlv({ tag: DER.oid, content: Buffer.from(body) });
}

function pad(value: number, width = 2): string {
  return String(value).padStart(width, "0");
}

function time({ date }: { date: Date }): Buffer {
  const year = date.getUTCFullYear();
  const rest = `${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  // RFC 5280: UTCTime through 2049, GeneralizedTime from 2050.
  return year < 2050
    ? tlv({ tag: DER.utcTime, content: Buffer.from(`${pad(year % 100)}${rest}`, "ascii") })
    : tlv({ tag: DER.generalizedTime, content: Buffer.from(`${pad(year, 4)}${rest}`, "ascii") });
}

function name({ commonName }: { commonName: string }): Buffer {
  const attribute = seq(
    oid({ dotted: "2.5.4.3" }),
    tlv({ tag: DER.utf8String, content: Buffer.from(commonName, "utf8") }),
  );
  return seq(tlv({ tag: DER.set, content: attribute }));
}

function ipBytes({ host }: { host: string }): Buffer | undefined {
  if (net.isIPv4(host)) return Buffer.from(host.split(".").map(Number));
  if (net.isIPv6(host)) {
    const [head = "", tail = ""] = host.split("::");
    const headGroups = head === "" ? [] : head.split(":");
    const tailGroups = host.includes("::") && tail !== "" ? tail.split(":") : [];
    const missing = 8 - headGroups.length - tailGroups.length;
    const groups = host.includes("::")
      ? [...headGroups, ...Array.from({ length: missing }, () => "0"), ...tailGroups]
      : headGroups;
    return Buffer.concat(
      groups.map((group) => {
        const value = Buffer.alloc(2);
        value.writeUInt16BE(Number.parseInt(group, 16));
        return value;
      }),
    );
  }
  return undefined;
}

function subjectAltName({ hosts }: { hosts: string[] }): Buffer {
  const names = hosts.map((host) => {
    const ip = ipBytes({ host });
    return ip
      ? tlv({ tag: 0x87, content: ip })
      : tlv({ tag: 0x82, content: Buffer.from(host, "ascii") });
  });
  return seq(
    oid({ dotted: "2.5.29.17" }),
    tlv({ tag: DER.octetString, content: seq(...names) }),
  );
}

function toPem({ der, label }: { der: Buffer; label: string }): string {
  const lines = der.toString("base64").match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\n${lines.join("\n")}\n-----END ${label}-----\n`;
}

/**
 * Generate a self-signed certificate valid for `localhost`, `127.0.0.1` and
 * `::1` by default. Use `notBefore` / `notAfter` for expired or soon-to-expire
 * certificates (TLS health checks assert on days remaining).
 */
export function selfSignedTls({
  commonName = "localhost",
  hosts = ["localhost", "127.0.0.1", "::1"],
  notBefore = new Date(Date.now() - 60 * 60 * 1000),
  notAfter,
  validDays = 365,
}: SelfSignedTlsOptions = {}): SelfSignedTls {
  const end = notAfter ?? new Date(notBefore.getTime() + validDays * 24 * 60 * 60 * 1000);
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const spki = publicKey.export({ type: "spki", format: "der" });

  const signatureAlgorithm = seq(oid({ dotted: "1.2.840.10045.4.3.2" })); // ecdsa-with-SHA256
  const serial = randomBytes(16);
  serial[0] = (serial[0] ?? 0) & 0x7F; // positive INTEGER
  if (serial[0] === 0) serial[0] = 1;
  const issuerAndSubject = name({ commonName });

  const extensions = tlv({
    tag: 0xA3,
    content: seq(
      subjectAltName({ hosts }),
      // basicConstraints (critical): CA:TRUE so the cert is usable as a trust anchor.
      seq(
        oid({ dotted: "2.5.29.19" }),
        tlv({ tag: DER.boolean, content: Buffer.from([0xFF]) }),
        tlv({
          tag: DER.octetString,
          content: seq(tlv({ tag: DER.boolean, content: Buffer.from([0xFF]) })),
        }),
      ),
    ),
  });

  const tbs = seq(
    tlv({ tag: 0xA0, content: tlv({ tag: DER.integer, content: Buffer.from([0x02]) }) }), // v3
    tlv({ tag: DER.integer, content: serial }),
    signatureAlgorithm,
    issuerAndSubject,
    seq(time({ date: notBefore }), time({ date: end })),
    issuerAndSubject,
    spki,
    extensions,
  );

  const signature = sign("sha256", tbs, { key: privateKey, dsaEncoding: "der" });
  const certificate = seq(
    tbs,
    signatureAlgorithm,
    tlv({ tag: DER.bitString, content: Buffer.concat([Buffer.from([0x00]), signature]) }),
  );

  const cert = toPem({ der: certificate, label: "CERTIFICATE" });
  const key = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const parsed = new X509Certificate(cert);
  return {
    key,
    cert,
    ca: cert,
    notBefore,
    notAfter: end,
    fingerprint256: parsed.fingerprint256,
  };
}
