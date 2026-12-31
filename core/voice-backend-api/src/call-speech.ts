/**
 * The speech of ONE call, produced ahead of the moment it is heard.
 *
 * A model voice on a CPU takes seconds for a sentence. A provider on which
 * Checkstack speaks therefore gets this synthesizer instead of the platform's:
 *
 * - everything the flow can say is produced as soon as the call is created,
 *   the opening (what is said before it first waits for the callee) first;
 * - the platform dials once it is all there (`prepared`), so nothing is left to
 *   wait for on the phone. Fixed sentences come from the stored clips, so only
 *   what an alert fills in takes time;
 * - an alert never waits long for its voice: after `PREPARE_BEFORE_DIAL_MS` the
 *   call is placed anyway. When the first sentence is still not ready at
 *   pickup, a short fixed line (or a tone) is heard first.
 *
 * A voice on one or two CPUs cannot do two sentences at once without both
 * taking twice as long, so a sentence a caller is hearing or waiting for has
 * priority: it starts at once, and nothing is prepared on the pod while it is
 * produced. A preparation that is already running pauses before its next
 * piece (the piece in flight cannot be stopped).
 *
 * Pod-local and in memory: it lives as long as the call it belongs to and is
 * never a source of truth (the clips themselves are cached by the platform).
 */
import {
  FALLBACK_LOCALE,
  initialInterpreterState,
  isCompiledListenNode,
  type CompiledCallFlow,
} from "@checkstack/voice-common";
import { extractErrorMessage } from "@checkstack/common";
import { interpretCall, textsFrom } from "./flow-interpreter";
import { builtInMessages } from "./flow-compile";
import type { FlowNodeRegistry } from "./flow-node";
import type { SynthesizeArgs, TtsResult, TtsSynthesizer } from "./index";

/** Sentences one pod produces ahead of time at once; more wait their turn. */
export const MAX_PARALLEL_PREPARATIONS = 1;
/** How long the first sentence may take after it is asked for before the opening line plays. */
export const OPENING_GRACE_MS = 300;

/** Longest a call waits for its speech before it is dialed anyway. */
const PREPARE_BEFORE_DIAL_MS = 15_000;

/** The fixed line heard while the first sentence is still being produced. */
const OPENINGS: Record<string, string> = {
  en: "This is Checkstack with an alert.",
  de: "Hier ist Checkstack mit einer Meldung.",
};

/** The opening line of a locale; undefined without a translation (a tone plays then). */
export function openingText({ locale }: { locale: string }): string | undefined {
  return OPENINGS[locale] ?? OPENINGS[locale.split("-")[0] ?? ""];
}

/** Every opening line, to be prerendered with the other fixed texts. */
export function openingTexts(): Array<{ text: string; locale: string }> {
  return Object.entries(OPENINGS).map(([locale, text]) => ({
    text,
    locale: locale === "en" ? FALLBACK_LOCALE : locale,
  }));
}

/** A short two-tone signal: 8 kHz 16-bit PCM. */
function tone(): TtsResult {
  const samples = new Int16Array(4000);
  for (let index = 0; index < samples.length; index++) {
    const hz = index < 2000 ? 660 : 880;
    samples[index] = Math.round(
      6000 * Math.sin((2 * Math.PI * hz * index) / 8000),
    );
  }
  return {
    audio: new Uint8Array(samples.buffer),
    format: "pcm_s16le_8k",
    durationMs: 500,
  };
}

/** One sentence being produced: its pieces can be read while more arrive. */
interface Sentence {
  readonly pieces: readonly TtsResult[];
  readonly done: boolean;
  /** Set when production failed. */
  readonly failure: { error: unknown } | undefined;
  /** Start producing now; later calls return the same run. */
  produce(): Promise<void>;
  /**
   * A caller waits for this sentence: it has priority until the returned
   * function is called or it is produced.
   */
  listen(): () => void;
  /** Resolves when a piece is added or production ends. */
  changed(): Promise<void>;
}

/** What is spoken for `args`: its text may still be being written. */
async function spokenArgs({
  args,
  rewrite,
}: {
  args: SynthesizeArgs;
  rewrite: Promise<string> | undefined;
}): Promise<SynthesizeArgs> {
  return rewrite ? { ...args, text: await rewrite } : args;
}

function sentence({
  tts,
  args,
  rewrite,
  signal,
  queue,
  urgent = false,
}: {
  tts: TtsSynthesizer;
  args: SynthesizeArgs;
  rewrite?: Promise<string>;
  signal?: AbortSignal;
  queue: PreparationQueue;
  /** Produced without waiting even while nobody listens (the opening line). */
  urgent?: boolean;
}): Sentence {
  const pieces: TtsResult[] = [];
  let done = false;
  let failure: { error: unknown } | undefined;
  let running: Promise<void> | undefined;
  let next = Promise.withResolvers<void>();
  const notify = () => {
    const current = next;
    next = Promise.withResolvers<void>();
    current.resolve();
  };
  let listeners = 0;
  let synthesizing = false;
  let release: (() => void) | undefined;
  let wake = Promise.withResolvers<void>();
  /** Hold the preparations of the pod while a caller waits for this synthesis. */
  const update = () => {
    const live = listeners > 0 && synthesizing && !done;
    if (live && !release) release = queue.hold();
    if (!live && release) {
      release();
      release = undefined;
    }
  };
  const finish = () => {
    done = true;
    update();
    wake.resolve();
    notify();
  };
  signal?.addEventListener("abort", finish, { once: true });
  const run = async () => {
    try {
      const spoken = await spokenArgs({ args, rewrite });
      if (signal?.aborted) return;
      synthesizing = true;
      update();
      const stream = tts.synthesizeStream(spoken)[Symbol.asyncIterator]();
      for (;;) {
        while (listeners === 0 && !urgent && queue.isHeld() && !done) {
          await Promise.race([queue.whenFree(), wake.promise]);
        }
        const next = await stream.next();
        if (next.done || signal?.aborted) break;
        pieces.push(next.value);
        notify();
      }
      // Stops an engine that would compute further pieces.
      if (signal?.aborted) await stream.return?.();
    } catch (error) {
      failure = { error };
    } finally {
      finish();
    }
  };
  return {
    pieces,
    get done() {
      return done;
    },
    get failure() {
      return failure;
    },
    produce: () => (running ??= run()),
    listen() {
      listeners++;
      update();
      wake.resolve();
      wake = Promise.withResolvers<void>();
      let left = false;
      return () => {
        if (left) return;
        left = true;
        listeners--;
        update();
      };
    },
    changed: () => (done ? Promise.resolve() : next.promise),
  };
}

const keyOf = ({ text, locale, voice }: SynthesizeArgs) =>
  JSON.stringify([locale, voice ?? "", text]);

/**
 * Runs at most `limit` preparations at once, `first` ones ahead of the others,
 * and starts none while a sentence somebody waits for is held.
 */
export function createPreparationQueue({ limit }: { limit: number }) {
  const firsts: Array<() => Promise<void>> = [];
  const others: Array<() => Promise<void>> = [];
  let active = 0;
  let held = 0;
  let free = Promise.withResolvers<void>();
  const pump = () => {
    while (held === 0 && active < limit) {
      const job = firsts.shift() ?? others.shift();
      if (!job) return;
      active++;
      void job().finally(() => {
        active--;
        pump();
      });
    }
  };
  return {
    add({ job, first = false }: { job: () => Promise<void>; first?: boolean }) {
      (first ? firsts : others).push(job);
      pump();
    },
    /** A sentence somebody waits for is being produced; call the result when it is done. */
    hold(): () => void {
      held++;
      return () => {
        held--;
        if (held > 0) return;
        free.resolve();
        free = Promise.withResolvers<void>();
        pump();
      };
    },
    isHeld: () => held > 0,
    whenFree: () => free.promise,
  };
}

export type PreparationQueue = ReturnType<typeof createPreparationQueue>;

/** One per pod, shared by all its calls. */
const podQueue = createPreparationQueue({ limit: MAX_PARALLEL_PREPARATIONS });

/**
 * For each question of the flow: the texts that can be spoken after it is
 * answered (or not), up to the next question.
 */
function followUpsOf({
  flow,
  nodes,
}: {
  flow: CompiledCallFlow;
  nodes: FlowNodeRegistry;
}): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const state = initialInterpreterState();
  const messages = {
    ...builtInMessages({ locale: flow.locale }),
    ...flow.messages,
  };
  const add = (prompt: string, texts: readonly string[]) =>
    out.set(prompt, [...new Set([...(out.get(prompt) ?? []), ...texts])]);
  for (const node of flow.nodes) {
    const definition = nodes.get(node.type);
    if (!definition?.asksCaller) continue;
    const step = definition.enter({
      node,
      ctx: { composed: undefined, messages },
    });
    if (step.kind !== "wait") continue;
    const { command } = step;
    if (command.type !== "gather" && command.type !== "listen") continue;
    const texts = Object.values(node.routes).flatMap((nodeId) =>
      textsFrom({ flow, state, nodeId, nodes }),
    );
    add(command.prompt, texts);
    // An assistant step also speaks these, and asks the short follow-up after an answer.
    if (!isCompiledListenNode(node) || node.mode !== "assistant") continue;
    const followUp =
      node.keys.length > 0 ? messages.followUpWithKeys : messages.followUp;
    const spoken = [
      messages.notUnderstood,
      messages.technicalFailure,
      messages.technicalFailureAgain,
      messages.keysHint,
      messages.confirmAcknowledge,
      messages.stillOpen,
      followUp,
      ...texts,
    ];
    add(command.prompt, spoken);
    add(followUp, spoken);
  }
  return out;
}

/** The synthesizer of one call. */
export interface CallSpeech extends TtsSynthesizer {
  /**
   * Resolves once everything the flow can say is produced (`true`), or after
   * `maxMs` (`false`). A sentence that could not be produced counts as done: it
   * is tried again when it is spoken. Never rejects.
   */
  prepared(args?: { maxMs?: number }): Promise<boolean>;
  /** The whole audio of a text, only when it is produced in full right now. */
  ready(args: { text: string }): TtsResult | undefined;
}

/**
 * The synthesizer of one call. Creating it starts producing the call's speech
 * and returns at once. Abort `signal` when the call is over: nothing further
 * is produced for it.
 */
export function createCallSpeech({
  tts,
  flow,
  nodes,
  locale,
  signal,
  graceMs = OPENING_GRACE_MS,
  queue = podQueue,
  rewrites,
  fillers = [],
  log,
}: {
  tts: TtsSynthesizer;
  flow: CompiledCallFlow;
  nodes: FlowNodeRegistry;
  locale: string;
  signal?: AbortSignal;
  graceMs?: number;
  queue?: PreparationQueue;
  /**
   * Texts of the flow that are replaced once written (an assistant's text for
   * its fallback). A promise must resolve to what is spoken and never reject.
   */
  rewrites?: ReadonlyMap<string, Promise<string>>;
  /** The short phrases said while a reply takes long: produced with the call's own texts. */
  fillers?: readonly string[];
  log?: (message: string) => void;
}): CallSpeech {
  const sentences = new Map<string, Sentence>();
  const sentenceFor = (
    args: SynthesizeArgs,
    { urgent }: { urgent?: boolean } = {},
  ) => {
    const key = keyOf(args);
    let found = sentences.get(key);
    if (!found) {
      found = sentence({
        tts,
        args,
        rewrite: rewrites?.get(args.text),
        signal,
        queue,
        urgent,
      });
      sentences.set(key, found);
    }
    return found;
  };
  const prepare = (
    texts: readonly string[],
    { opening: isOpening = false }: { opening?: boolean } = {},
  ): Sentence[] => {
    const queued: Sentence[] = [];
    for (const [index, text] of texts.entries()) {
      if (text.trim() === "") continue;
      const wanted = sentenceFor({ text, locale });
      queued.push(wanted);
      // A text still being written must not hold a place in the queue.
      void Promise.resolve(rewrites?.get(text)).then(() =>
        // The first words of a call go before anything else that is waiting.
        queue.add({
          job: () => wanted.produce(),
          first: isOpening && index === 0,
        }),
      );
    }
    return queued;
  };

  // The opening line is prerendered, so it does not wait for a free place.
  const line = openingText({ locale });
  const opening =
    line === undefined
      ? undefined
      : sentenceFor({ text: line, locale }, { urgent: true });
  void opening?.produce();

  const followUps = followUpsOf({ flow, nodes });
  const spoken = prepare(
    interpretCall({
      flow,
      state: initialInterpreterState(),
      event: { type: "start" },
      nodes,
    }).commands.flatMap((command) => {
      if (command.type === "say") return [command.text];
      if (command.type === "gather" || command.type === "listen")
        return [command.prompt];
      return [];
    }),
    { opening: true },
  );
  // The phrases are short, usually stored already and useless unless ready:
  // they go before what can follow a question.
  spoken.push(
    ...prepare(fillers),
    ...prepare([...new Set([...followUps.values()].flat())]),
  );
  const allSpoken = Promise.all(
    spoken.map(async (wanted) => {
      while (!wanted.done) await wanted.changed();
    }),
  );

  /** Reads a sentence that the reader listens to. */
  async function* read({
    args,
    wanted,
    retried = false,
  }: {
    args: SynthesizeArgs;
    wanted: Sentence;
    retried?: boolean;
  }): AsyncGenerator<TtsResult, void, undefined> {
    let index = 0;
    for (;;) {
      if (index < wanted.pieces.length) {
        yield wanted.pieces[index++]!;
        continue;
      }
      if (!wanted.done) {
        await wanted.changed();
        continue;
      }
      if (!wanted.failure) return;
      // Producing it ahead failed: try once more now, then let the error through.
      sentences.delete(keyOf(args));
      if (retried || index > 0) throw wanted.failure.error;
      log?.(
        `Preparing speech failed, trying again: ${extractErrorMessage(wanted.failure.error)}`,
      );
      const again = demand(args);
      try {
        yield* read({ args, wanted: again.wanted, retried: true });
      } finally {
        again.leave();
      }
      return;
    }
  }

  /**
   * The sentence a caller asks for starts at once, whatever the queue holds.
   * What can follow it is prepared once it is produced, never beside it.
   */
  function demand(args: SynthesizeArgs) {
    const wanted = sentenceFor(args);
    const leave = wanted.listen();
    void wanted.produce().then(() => {
      if (!signal?.aborted) prepare(followUps.get(args.text) ?? []);
    });
    return { wanted, leave };
  }

  let first = true;
  return {
    async prepared({ maxMs = PREPARE_BEFORE_DIAL_MS } = {}) {
      const { promise, resolve } = Promise.withResolvers<boolean>();
      const timer = setTimeout(() => resolve(false), maxMs);
      void allSpoken.then(() => resolve(true));
      const ready = await promise;
      clearTimeout(timer);
      return ready;
    },
    ready({ text }) {
      const found = sentences.get(keyOf({ text, locale }));
      if (!found?.done || found.failure || found.pieces.length === 0) return;
      return joined({ pieces: found.pieces });
    },
    async synthesize(args) {
      const { wanted, leave } = demand(args);
      try {
        const pieces: TtsResult[] = [];
        for await (const piece of read({ args, wanted })) pieces.push(piece);
        return joined({ pieces });
      } finally {
        leave();
      }
    },
    async *synthesizeStream(args) {
      const isFirst = first;
      first = false;
      const { wanted, leave } = demand(args);
      try {
        if (isFirst && wanted.pieces.length === 0 && !wanted.done) {
          const { promise, resolve } = Promise.withResolvers<void>();
          const timer = setTimeout(resolve, graceMs);
          await Promise.race([wanted.changed(), promise]);
          clearTimeout(timer);
          if (wanted.pieces.length === 0 && !wanted.done) {
            if (opening && opening.done && opening.pieces.length > 0)
              yield* opening.pieces;
            else yield tone();
          }
        }
        yield* read({ args, wanted });
      } finally {
        leave();
      }
    },
  };
}

function joined({ pieces }: { pieces: readonly TtsResult[] }): TtsResult {
  const audio = new Uint8Array(
    pieces.reduce((sum, piece) => sum + piece.audio.byteLength, 0),
  );
  let offset = 0;
  for (const piece of pieces) {
    audio.set(piece.audio, offset);
    offset += piece.audio.byteLength;
  }
  return {
    audio,
    format: pieces[0]?.format ?? "pcm_s16le_8k",
    durationMs: pieces.reduce((sum, piece) => sum + piece.durationMs, 0),
  };
}
