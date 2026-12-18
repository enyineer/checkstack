import { pcm16ToBytes } from "@checkstack/voice-backend-api";
import type { RemoteFetch } from "./remote";
import { wavForWhisper } from "./wav";

export interface RecordedCall {
  url: string;
  method: string | undefined;
  headers: Record<string, string>;
  body: BodyInit | null | undefined;
}

/** A WAV answer like a TTS server's: 1 s of 8 kHz audio upsampled to 16 kHz. */
export const SPEECH_WAV = wavForWhisper({
  pcm8k: pcm16ToBytes({ samples: new Int16Array(8000).fill(500) }),
});

/** A fake `fetch` that records each call and answers with `answer(call)`. */
export function fakeFetch({
  answer,
}: {
  answer: (call: RecordedCall) => Response | Promise<Response>;
}): RemoteFetch & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fn = async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: RecordedCall = {
      url: String(input),
      method: init?.method,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body,
    };
    calls.push(call);
    return answer(call);
  };
  return Object.assign(fn, { calls });
}

export const wavResponse = () =>
  new Response(SPEECH_WAV as BodyInit, {
    status: 200,
    headers: { "content-type": "audio/wav" },
  });
export const jsonResponse = ({
  body,
  status = 200,
}: {
  body: unknown;
  status?: number;
}) => Response.json(body, { status });
