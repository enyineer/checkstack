/**
 * Why a probe could not complete, as one plain sentence: what it could not do,
 * at which address, and why ("Could not connect to orders-db:5432: connection
 * refused"). Read-time, from what a run stores (the stage, the message, the
 * error code on newer runs), so runs of every release read the same.
 */
import { TransportStageIdSchema, type TransportStageId } from "@checkstack/common";
import { z } from "zod";

/** What a run (or a check item) stores about a transport failure. */
export const TransportRecordSchema = z.object({
  stage: TransportStageIdSchema,
  timedOut: z.boolean().optional(),
  message: z.string().optional(),
  /** The error's code ("ECONNREFUSED"); absent on runs of older releases. */
  code: z.string().optional(),
  /** Where the probe connected to ("orders-db:5432"); absent on runs of older releases. */
  target: z.string().optional(),
});
export type TransportRecord = z.infer<typeof TransportRecordSchema>;

const CODE_WORDS: Readonly<Record<string, string>> = {
  ECONNREFUSED: "connection refused",
  ConnectionRefused: "connection refused",
  EHOSTUNREACH: "the host cannot be reached",
  ENETUNREACH: "the network cannot be reached",
  ENOTFOUND: "the name does not exist",
  EAI_NONAME: "the name does not exist",
  ENODATA: "the name has no address",
  EAI_AGAIN: "the name server did not answer",
  EAI_FAIL: "the name server failed",
  ECONNRESET: "the other side closed the connection",
  EPIPE: "the other side closed the connection",
  ETIMEDOUT: "no answer in time",
};

/** An error that is nothing but a code and an address: "connect ECONNREFUSED 10.0.0.1:5432". */
const BARE_CODE = /^(?:Error:\s*)?(?:(?:connect|read|write|getaddrinfo|query\w+)\s+)?([A-Z][A-Za-z_]{3,})(?:\s+([\w.:[\]-]+))?$/;
/** An error that starts with its code: "ECONNREFUSED: Unable to connect. ...". */
const LEADING_CODE = /^(?:Error:\s*)?([A-Z][A-Za-z_]{3,}):\s/;
/** What a driver puts in front of the error it passes on. */
const WRAPPER = /^(?:Error:\s*)?(?:failed to connect|unable to connect|(?:connection|connect) failed):\s*/i;
/** Texts that say no more than that connecting failed. */
const SAYS_NOTHING = /^(?:Error:\s*)?(?:failed to connect|(?:connection|connect) failed|unable to connect(?:\. is the computer able to access the url\?)?)\.?$/i;
const SAYS_ONLY_TIMEOUT = /^(?:Error:\s*)?(?:(?:connection|connect|request)\s+)?(?:timed out|timeout)\.?$/i;

function plainMessage(message: string | undefined): string | undefined {
  return message?.replaceAll(/\s+/g, " ").trim().replace(WRAPPER, "");
}

/** The address a bare error code names: "connect ECONNREFUSED 10.0.0.1:5432". */
function addressIn(message: string | undefined): string | undefined {
  const [, code = "", address] = BARE_CODE.exec(plainMessage(message) ?? "") ?? [];
  return code in CODE_WORDS ? address : undefined;
}

/**
 * The cause in plain words, or `undefined` when the stored text says nothing
 * beyond "it failed". A message that explains more than a code is kept.
 */
export function transportCause({
  message,
  code,
  timedOut,
}: {
  message: string | undefined;
  code?: string;
  timedOut?: boolean;
}): string | undefined {
  const text = plainMessage(message);
  if (text && SAYS_ONLY_TIMEOUT.test(text)) return CODE_WORDS.ETIMEDOUT;
  if (!text || SAYS_NOTHING.test(text)) {
    return CODE_WORDS[code ?? ""] ?? (timedOut ? CODE_WORDS.ETIMEDOUT : undefined);
  }
  const bare = (BARE_CODE.exec(text) ?? LEADING_CODE.exec(text))?.[1];
  return (bare ? CODE_WORDS[bare] : undefined) ?? text;
}

/** What failed at a stage; `undefined`: the cause alone says it. */
function whatFailed({ stage, target }: { stage: TransportStageId; target: string | undefined }): string | undefined {
  switch (stage) {
    case "dns": {
      return target ? `Could not look up ${target}` : "Could not look up the address";
    }
    case "connect": {
      return target ? `Could not connect to ${target}` : "Could not connect";
    }
    case "tls": {
      return target ? `Could not open a secure connection to ${target}` : "Could not open a secure connection";
    }
    // A later stage covers everything a check can meet once connected (a
    // rejected password, a missing browser): only the address goes in front.
    case "request":
    case "response": {
      return target;
    }
  }
}

/** The sentence for a run whose probe could not complete. */
export function transportSentence({
  record,
  message,
  target: currentTarget,
}: {
  record: TransportRecord | undefined;
  /** The run's own error text, when the record has none. */
  message: string | undefined;
  /** Where the check connects to now, for a run that did not store it. */
  target: string | undefined;
}): string | undefined {
  const target = record?.target ?? currentTarget ?? addressIn(record?.message ?? message);
  const cause = transportCause({
    message: record?.message ?? message,
    ...(record?.code ? { code: record.code } : {}),
    ...(record?.timedOut ? { timedOut: true } : {}),
  });
  // A cause that names the address already says where.
  if (cause && target && !Object.values(CODE_WORDS).includes(cause) && cause.includes(target)) return cause;
  const what = record ? whatFailed({ stage: record.stage, target }) : target;
  if (!cause) return what === target ? (target ? `Could not reach ${target}` : undefined) : what;
  return what ? `${what}: ${cause}` : cause;
}

/**
 * The error as received, when it says more than the sentence above it does.
 * Shown as the detail of a failed run, so it never repeats the sentence.
 */
export function transportDetail({
  message,
  sentence,
}: {
  message: string | undefined;
  sentence: string;
}): string | undefined {
  const text = message?.trim();
  if (!text || SAYS_NOTHING.test(text) || SAYS_ONLY_TIMEOUT.test(text)) return undefined;
  return sentence.toLowerCase().includes(text.toLowerCase()) ? undefined : text;
}
