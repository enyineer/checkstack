import type { ChildPipe, SpawnProgram } from "./pack-process";
import {
  ANSWER,
  createFrameDecoder,
  encodeFrame,
  REQUEST,
  type Frame,
} from "./protocol";

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

export interface FakeSession {
  live: boolean;
  language: string;
  hints: string;
  audio: number[];
  ended?: "finish" | "abort";
}

/**
 * The speech program, in memory: it speaks the same protocol. `answer` decides
 * what a finished recognition returns, `onAudio` what a live one reports.
 */
export function fakeProgram({
  ready = true,
  answer = () => "[]",
  onAudio = () => {},
}: {
  ready?: boolean;
  answer?: (args: { session: FakeSession }) => string;
  onAudio?: (args: {
    session: FakeSession;
    events: (json: string) => void;
  }) => void;
} = {}) {
  const processes: Array<{
    modelPath: string;
    sessions: Map<number, FakeSession>;
    killed: boolean;
    crash(): void;
  }> = [];
  const spawn: SpawnProgram = ({ args }) => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const exited = Promise.withResolvers<number>();
    const stdout = new ReadableStream<Uint8Array>({
      start: (given) => void (controller = given),
    });
    let done = false;
    const stop = (code: number) => {
      if (done) return;
      done = true;
      controller.close();
      exited.resolve(code);
    };
    const sessions = new Map<number, FakeSession>();
    const process = {
      modelPath: args[0]!,
      sessions,
      killed: false,
      crash: () => stop(134),
    };
    processes.push(process);
    const send = (type: number, session: number, text: string) => {
      if (!done) {
        controller.enqueue(
          encodeFrame({ type, session, payload: encode(text) }),
        );
      }
    };
    if (ready) send(ANSWER.ready, 0, "de,fr");
    const decoder = createFrameDecoder();
    const handle = (frame: Frame) => {
      if (frame.type === REQUEST.open) {
        const [language = "", hints = ""] = decode(
          frame.payload.subarray(1),
        ).split("\n");
        sessions.set(frame.session, {
          live: frame.payload[0] === 0,
          language,
          hints,
          audio: [],
        });
        return;
      }
      const session = sessions.get(frame.session)!;
      switch (frame.type) {
        case REQUEST.audio: {
          session.audio.push(...frame.payload);
          onAudio({
            session,
            events: (json) => send(ANSWER.events, frame.session, json),
          });
          break;
        }
        case REQUEST.finish: {
          session.ended = "finish";
          send(ANSWER.result, frame.session, answer({ session }));
          break;
        }
        case REQUEST.abort: {
          session.ended = "abort";
          break;
        }
      }
    };
    const pipe: ChildPipe = {
      write: (bytes) => {
        if (done) throw new Error("broken pipe");
        for (const frame of decoder.push({ bytes })) handle(frame);
      },
      stdout,
      exited: exited.promise,
      kill: () => {
        process.killed = true;
        stop(137);
      },
    };
    return pipe;
  };
  return { spawn, processes };
}
