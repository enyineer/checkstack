import { z } from "zod";

/** The longest PEM text accepted for one certificate or one pasted bundle. */
export const MAX_PEM_LENGTH = 200_000;

const BLOCK = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
const PRIVATE_KEY_MARKER = /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/;

/** Why a pasted PEM text cannot be used as a trusted certificate. */
export type PemProblem =
  "empty" | "private-key" | "no-certificate" | "other-blocks" | "malformed";

/** The user-facing message of a {@link PemProblem}. */
export function pemProblemMessage({
  problem,
}: {
  problem: PemProblem;
}): string {
  switch (problem) {
    case "empty": {
      return "Paste a PEM certificate (-----BEGIN CERTIFICATE-----).";
    }
    case "private-key": {
      return "This text contains a PRIVATE KEY. Never paste a private key: it was not stored. Paste only the public certificate (-----BEGIN CERTIFICATE-----).";
    }
    case "no-certificate": {
      return "No certificate found. A PEM certificate starts with -----BEGIN CERTIFICATE-----.";
    }
    case "other-blocks": {
      return "Only CERTIFICATE blocks are accepted (found another PEM block type such as a CSR or a key).";
    }
    case "malformed": {
      return "The certificate text is not valid base64 PEM.";
    }
  }
}

/** The result of splitting a PEM text into certificates. */
export type PemSplit =
  { ok: true; certificates: string[] } | { ok: false; problem: PemProblem };

/**
 * Split a PEM text into its CERTIFICATE blocks, normalized (LF line endings,
 * 64-column body, trailing newline). Refuses a private key anywhere in the
 * text (a classic paste mistake), any other block type, and malformed base64.
 * Text between blocks (for example `Bag Attributes` of an exported bundle) is
 * ignored.
 */
export function splitPemCertificates({ text }: { text: string }): PemSplit {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, problem: "empty" };
  if (PRIVATE_KEY_MARKER.test(trimmed)) {
    return { ok: false, problem: "private-key" };
  }
  const certificates: string[] = [];
  for (const match of trimmed.matchAll(BLOCK)) {
    const type = match[1] ?? "";
    if (type !== "CERTIFICATE" && type !== "TRUSTED CERTIFICATE") {
      return { ok: false, problem: "other-blocks" };
    }
    const body = (match[2] ?? "").replaceAll(/\s+/g, "");
    if (body === "" || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
      return { ok: false, problem: "malformed" };
    }
    const lines = body.match(/.{1,64}/g) ?? [];
    certificates.push(
      `-----BEGIN CERTIFICATE-----\n${lines.join("\n")}\n-----END CERTIFICATE-----\n`,
    );
  }
  if (certificates.length === 0) {
    return { ok: false, problem: "no-certificate" };
  }
  return { ok: true, certificates };
}

/**
 * ONE certificate in PEM form, as stored. Refuses private keys and anything
 * that is not exactly one certificate.
 */
export const PemCertificateSchema = z
  .string()
  .max(MAX_PEM_LENGTH)
  .superRefine((value, ctx) => {
    const split = splitPemCertificates({ text: value });
    if (!split.ok) {
      ctx.addIssue({
        code: "custom",
        message: pemProblemMessage({ problem: split.problem }),
      });
      return;
    }
    if (split.certificates.length !== 1) {
      ctx.addIssue({
        code: "custom",
        message: "Add one certificate per entry (this text has several).",
      });
    }
  });
