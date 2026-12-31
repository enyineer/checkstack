/** Messages between an `RtpSession` and the thread that owns its socket. */
import type { G711Law } from "./g711";

/** Indexes of the shared counters. */
export const SENT_PACKETS = 0;
export const SENT_PROMPT_FRAMES = 1;

export type ToPacer =
  | {
      type: "bind";
      family: 4 | 6;
      address: string;
      ports: number[];
      counters: SharedArrayBuffer;
    }
  | { type: "start" }
  | {
      type: "media";
      remote?: { address: string; port: number };
      law: G711Law;
      payloadType: number;
    }
  | { type: "play"; id: number; data: Uint8Array; loop: boolean }
  | { type: "stop" }
  | { type: "fade"; ms: number }
  | { type: "close" };

export type FromPacer =
  | { type: "bound"; port: number | undefined }
  | { type: "datagram"; data: Uint8Array; address: string; port: number }
  | { type: "done"; id: number }
  /** The socket is closed: the thread can be ended. */
  | { type: "closed" };
