import { z } from "zod";

/**
 * The protocol of the program `checkstack-tinyasr` (`../native/src/main.rs`;
 * change both together). Every frame, both ways, is
 * `u32 LE payload length, u8 type, u32 LE session id, payload`.
 */
export const REQUEST = {
  open: 1,
  audio: 2,
  finish: 3,
  abort: 4,
} as const;

export const ANSWER = {
  /** Sent once, when the models are loaded: the model's language codes. */
  ready: 128,
  /** Live recognition events (JSON). */
  events: 129,
  /** The last events of a live recognition, or the words of a whole one (JSON). Ends the session. */
  result: 130,
  /** Why a session failed (text). Ends the session. */
  error: 131,
} as const;

const HEADER_BYTES = 9;
/** The program refuses larger frames; a larger answer means a broken stream. */
export const MAX_FRAME_BYTES = 1 << 20;

export interface Frame {
  type: number;
  session: number;
  payload: Uint8Array;
}

export function encodeFrame({
  type,
  session,
  payload = new Uint8Array(0),
}: {
  type: number;
  session: number;
  payload?: Uint8Array;
}): Uint8Array {
  const out = new Uint8Array(HEADER_BYTES + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, payload.length, true);
  view.setUint8(4, type);
  view.setUint32(5, session, true);
  out.set(payload, HEADER_BYTES);
  return out;
}

/** Collects frames from bytes that arrive in any pieces. Throws on a broken stream. */
export function createFrameDecoder(): {
  push(args: { bytes: Uint8Array }): Frame[];
} {
  let held = new Uint8Array(0);
  return {
    push({ bytes }) {
      const joined = new Uint8Array(held.length + bytes.length);
      joined.set(held);
      joined.set(bytes, held.length);
      const view = new DataView(joined.buffer);
      const frames: Frame[] = [];
      let at = 0;
      while (joined.length - at >= HEADER_BYTES) {
        const length = view.getUint32(at, true);
        if (length > MAX_FRAME_BYTES) {
          throw new Error("The speech program sent an invalid frame.");
        }
        if (joined.length - at - HEADER_BYTES < length) break;
        frames.push({
          type: view.getUint8(at + 4),
          session: view.getUint32(at + 5, true),
          payload: joined.slice(
            at + HEADER_BYTES,
            at + HEADER_BYTES + length,
          ),
        });
        at += HEADER_BYTES + length;
      }
      held = joined.slice(at);
      return frames;
    },
  };
}

/** The payload that opens a recognition. */
export function openPayload({
  live,
  language,
  hints,
}: {
  live: boolean;
  language: string;
  hints: string;
}): Uint8Array {
  const text = new TextEncoder().encode(`${language}\n${hints}`);
  const out = new Uint8Array(text.length + 1);
  out[0] = live ? 0 : 1;
  out.set(text, 1);
  return out;
}

const WordSchema = z.object({
  text: z.string(),
  start: z.number(),
  end: z.number(),
  /** Written without a space before it (Chinese characters, Khmer syllables). */
  join: z.boolean().optional(),
});
export type Word = z.infer<typeof WordSchema>;

const EventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("commit"), words: z.array(WordSchema) }),
  z.object({ type: z.literal("replace"), words: z.array(WordSchema) }),
  z.object({
    type: z.literal("partial"),
    open: z.array(WordSchema),
    tail: z.array(WordSchema),
  }),
  z.object({ type: z.literal("eou"), at: z.number(), p: z.number() }),
]);
export type RecognitionEvent = z.infer<typeof EventSchema>;

export function parseEvents({
  json,
}: {
  json: string;
}): RecognitionEvent[] {
  return z.array(EventSchema).parse(JSON.parse(json));
}

export function parseWords({ json }: { json: string }): Word[] {
  return z.array(WordSchema).parse(JSON.parse(json));
}

export function textOfWords({ words }: { words: readonly Word[] }): string {
  let out = "";
  for (const word of words) {
    out += out === "" || word.join ? word.text : ` ${word.text}`;
  }
  return out.trim();
}

/** How sure the engine must be that the speaker finished. */
const END_OF_TURN_PROBABILITY = 0.5;

/** What a live recognition has heard, from its events. */
export function createTranscriptState(): {
  apply(args: { events: readonly RecognitionEvent[] }): {
    partial: string | undefined;
    endOfTurnMs: number | undefined;
  };
  /** The final words. */
  words(): Word[];
} {
  let committed: Word[] = [];
  let open: Word[] = [];
  return {
    apply({ events }) {
      let partial: string | undefined;
      let endOfTurnMs: number | undefined;
      for (const event of events) {
        switch (event.type) {
          case "commit": {
            committed = [...committed, ...event.words];
            open = [];
            break;
          }
          case "replace": {
            committed = [...event.words];
            open = [];
            break;
          }
          case "partial": {
            open = [...event.open, ...event.tail];
            partial = textOfWords({ words: [...committed, ...open] });
            break;
          }
          case "eou": {
            // Only a finished sentence: the newest verdict wins.
            endOfTurnMs =
              event.p > END_OF_TURN_PROBABILITY
                ? Math.round(event.at * 1000)
                : undefined;
            break;
          }
        }
      }
      return { partial, endOfTurnMs };
    },
    words: () => committed,
  };
}
