/**
 * Energy-based end-of-speech detection for one spoken answer on a phone call.
 *
 * Deliberately simple: telephone speech is loud against the line noise, and the
 * answers are short ("yes", "acknowledge", "what is wrong?"). The detector
 * learns the noise floor while it waits, calls a frame "loud" when its RMS is
 * well above that floor (and above an absolute minimum), starts the answer
 * after a few loud frames in a row, and ends it after a stretch of quiet (the
 * hangover), a maximum duration, or, when the far end stops sending audio
 * altogether (silence suppression), the same stretch of wall-clock time. A
 * speech engine that listens along may say the speaker is finished; the answer
 * then ends after a shorter quiet, never sooner.
 *
 * Pure and clock-free: every method takes the time as an argument, so tests
 * drive it with synthetic audio and a fake clock.
 */

/** Samples per second of telephone audio. */
export const SAMPLE_RATE = 8000;

export interface EndpointDetectorOptions {
  /** How long to wait for the caller to START speaking. */
  noSpeechTimeoutMs: number;
  /** Longest answer: the recording ends this long after speech started. */
  maxSpeechMs: number;
  /** Quiet this long after speech ends the answer. */
  hangoverMs?: number;
  /** The same once {@link SpeechEndpointDetector.turnEnded} was called. */
  earlyHangoverMs?: number;
  /** Loud frames in a row that start an answer (filters clicks and pops). */
  startFrames?: number;
  /** Loudness floor in RMS (16-bit scale): quieter than this is never speech. */
  minThresholdRms?: number;
  /** A frame is loud above `noiseFloor * noiseMultiplier`. */
  noiseMultiplier?: number;
  /**
   * How loud this caller speaks on this call ({@link SpeechEndpointDetector.speechLevel}
   * of an earlier answer). Without it the answer being recorded sets it.
   */
  callerLevel?: number;
}

export const DEFAULT_HANGOVER_MS = 900;
/**
 * The shortest quiet that ends an answer the speech engine judged finished.
 * Long enough for the pause between two sentences of one answer to be noticed
 * by the engine or by the caller speaking on.
 */
export const EARLY_HANGOVER_MS = 500;
export const DEFAULT_START_FRAMES = 3;
export const DEFAULT_MIN_THRESHOLD_RMS = 300;
export const DEFAULT_NOISE_MULTIPLIER = 3;
/**
 * How far below the caller's own voice a sound still counts as theirs. People
 * talking nearby arrive 10-20 dB below a voice at the handset.
 */
export const CALLER_LEVEL_DROP_DB = 8;
const CALLER_LEVEL_SHARE = 10 ** (-CALLER_LEVEL_DROP_DB / 20);
/**
 * Within a sentence people get much quieter than their loudest syllables,
 * above all towards its end. In 100 recordings of German and English speakers
 * nearly everything said stays within 18 dB, and 99 % of the stretches below
 * {@link CALLER_LEVEL_DROP_DB} last under 1.5 seconds. So shortly after the
 * caller's full voice, a softer one is still theirs; later it is not.
 */
export const SOFT_VOICE_DROP_DB = 18;
export const SOFT_VOICE_MS = 2000;
const SOFT_VOICE_SHARE = 10 ** (-SOFT_VOICE_DROP_DB / 20);
/**
 * The level of an answer is that of its Nth loudest 20 ms: a click cannot set
 * it, and however long others talk before or after, the caller still does.
 */
const LEVEL_FRAMES = 10;
const FRAME_SAMPLES = SAMPLE_RATE / 50;

export type EndpointDecision =
  /** The caller said something; `reason` is how it ended. */
  | { kind: "speech"; reason: "silence" | "end_of_turn" | "max_duration" }
  /** The caller never started speaking in time. */
  | { kind: "no_speech" };

/** Root-mean-square level of 16-bit samples; 0 for none. */
export function rmsOf({ samples }: { samples: Int16Array }): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / samples.length);
}

/** The quietest level that still counts as this caller speaking. */
export function callerGate({ level }: { level: number }): number {
  return level * CALLER_LEVEL_SHARE;
}

/** Keeps the loudest levels, loudest first. */
function addLevel({ loudest, level }: { loudest: number[]; level: number }) {
  if (loudest.length === LEVEL_FRAMES && level <= loudest.at(-1)!) return;
  const at = loudest.findIndex((other) => other < level);
  loudest.splice(at === -1 ? loudest.length : at, 0, level);
  if (loudest.length > LEVEL_FRAMES) loudest.pop();
}

const SOFT_VOICE_FRAMES = SOFT_VOICE_MS / 20;
/** This many frames in a row are a voice, not a click. */
const VOICE_FRAMES = 3;

/** Marks every frame of the runs of at least {@link VOICE_FRAMES} that pass. */
function voiced(passes: readonly boolean[]): boolean[] {
  const marked = passes.map(() => false);
  for (let index = VOICE_FRAMES - 1; index < passes.length; index++) {
    const from = index - VOICE_FRAMES + 1;
    if (passes.slice(from, index + 1).every(Boolean))
      marked.fill(true, from, index + 1);
  }
  return marked;
}

/** Audio kept around the caller's voice, so soft edges of words survive. */
const KEEP_BEFORE_FRAMES = 10;
const KEEP_AFTER_FRAMES = 15;
/** Removing less audible sound than this is not worth a second recognition. */
const DROPPED_FRAMES = 25;

/**
 * The answer with everything much quieter than the caller silenced, so that
 * what others said around it is not recognized as theirs. Undefined when there
 * was nothing worth removing.
 */
export function callerOnly({
  pcm,
  callerLevel,
}: {
  pcm: Uint8Array;
  callerLevel?: number;
}): Uint8Array | undefined {
  const samples = new Int16Array(new Uint8Array(pcm).buffer);
  const levels: number[] = [];
  for (let at = 0; at < samples.length; at += FRAME_SAMPLES) {
    levels.push(rmsOf({ samples: samples.subarray(at, at + FRAME_SAMPLES) }));
  }
  const loudest: number[] = [];
  for (const level of levels) addLevel({ loudest, level });
  const caller = Math.max(callerLevel ?? 0, loudest.at(-1) ?? 0);
  const full = voiced(levels.map((level) => level >= callerGate({ level: caller })));
  const soft = voiced(levels.map((level) => level >= caller * SOFT_VOICE_SHARE));
  const keep = levels.map(() => false);
  for (const [index, isFull] of full.entries()) {
    if (!isFull) continue;
    // The caller's full voice, and what they say more softly next to it.
    let from = index;
    let to = index;
    while (from > 0 && index - from < SOFT_VOICE_FRAMES && !full[from - 1]) from--;
    while (to < keep.length - 1 && to - index < SOFT_VOICE_FRAMES && !full[to + 1]) to++;
    for (let at = from; at <= to; at++) {
      if (!full[at] && !soft[at]) continue;
      const until = Math.min(keep.length, at + 1 + KEEP_AFTER_FRAMES);
      keep.fill(true, Math.max(0, at - KEEP_BEFORE_FRAMES), until);
    }
  }
  let dropped = 0;
  for (const [index, level] of levels.entries()) {
    if (keep[index]) continue;
    if (level > DEFAULT_MIN_THRESHOLD_RMS) dropped++;
    samples.fill(0, index * FRAME_SAMPLES, (index + 1) * FRAME_SAMPLES);
  }
  return dropped < DROPPED_FRAMES ? undefined : new Uint8Array(samples.buffer);
}

export class SpeechEndpointDetector {
  private readonly hangoverMs: number;
  private readonly earlyHangoverMs: number;
  private finished = false;
  private openQuietMs: number | undefined;
  private loudNow = false;
  private readonly startFrames: number;
  private readonly minThreshold: number;
  private readonly multiplier: number;
  private noiseFloor: number | undefined;
  private readonly loudest: number[] = [];
  private loudRun = 0;
  private speechStartedAt: number | undefined;
  private lastLoudAt = 0;
  /** When the caller's full voice was last heard. */
  private lastFullAt: number | undefined;
  private fullRun = 0;
  private result: EndpointDecision | undefined;

  constructor(
    private readonly options: EndpointDetectorOptions,
    private readonly startedAt: number,
  ) {
    this.hangoverMs = options.hangoverMs ?? DEFAULT_HANGOVER_MS;
    this.earlyHangoverMs = Math.min(
      options.earlyHangoverMs ?? EARLY_HANGOVER_MS,
      this.hangoverMs,
    );
    this.startFrames = options.startFrames ?? DEFAULT_START_FRAMES;
    this.minThreshold = options.minThresholdRms ?? DEFAULT_MIN_THRESHOLD_RMS;
    this.multiplier = options.noiseMultiplier ?? DEFAULT_NOISE_MULTIPLIER;
  }

  /** When the caller was last heard. */
  get lastHeardAt(): number {
    return this.lastLoudAt;
  }

  /** How loud the answer is, for the frames heard so far. */
  get speechLevel(): number {
    return this.loudest.at(-1) ?? 0;
  }

  /** How loud the caller speaks; 0 while that is unknown. */
  private get caller(): number {
    const own = this.loudest.length < LEVEL_FRAMES ? 0 : this.speechLevel;
    return Math.max(this.options.callerLevel ?? 0, own);
  }

  /** Whether the frame pushed last was loud. */
  get loud(): boolean {
    return this.loudNow;
  }

  /**
   * The speech engine judged the answer finished. It holds until the caller is
   * heard again.
   */
  turnEnded(): void {
    this.finished = true;
  }

  /**
   * The words so far leave the sentence open ("... and"): wait `ms` of quiet
   * before the answer ends. Undefined goes back to the usual wait.
   */
  expectMore(ms: number | undefined): void {
    this.openQuietMs = ms;
  }

  /** The decision, once there is one. */
  get decision(): EndpointDecision | undefined {
    return this.result;
  }

  /** True from the moment the answer started. */
  get speaking(): boolean {
    return this.speechStartedAt !== undefined && this.result === undefined;
  }

  /** The current loudness threshold (for tests and logs). */
  get threshold(): number {
    return Math.max(
      this.minThreshold,
      (this.noiseFloor ?? 0) * this.multiplier,
    );
  }

  /** Feed one frame of 8 kHz audio that arrived at `nowMs`. */
  push({
    samples,
    nowMs,
  }: {
    samples: Int16Array;
    nowMs: number;
  }): EndpointDecision | undefined {
    if (this.result) return this.result;
    const level = rmsOf({ samples });
    const audible = level > this.threshold;
    if (audible) addLevel({ loudest: this.loudest, level });
    const caller = this.caller;
    const full = audible && level >= callerGate({ level: caller });
    this.fullRun = full ? this.fullRun + 1 : 0;
    if (this.fullRun >= this.startFrames) this.lastFullAt = nowMs;
    // A softer voice goes on with the caller's sentence, but starts none.
    const inSentence =
      this.lastFullAt !== undefined && nowMs - this.lastFullAt <= SOFT_VOICE_MS;
    const loud =
      full ||
      (audible && inSentence && level >= caller * SOFT_VOICE_SHARE);
    if (!audible) {
      // Learn the floor from quiet frames only (a slow average, so speech never raises it).
      this.noiseFloor =
        this.noiseFloor === undefined
          ? level
          : this.noiseFloor * 0.9 + level * 0.1;
    }
    this.loudNow = loud;
    if (loud) {
      this.finished = false;
      this.loudRun += 1;
      // Later on, a single peak of somebody else keeps nothing open.
      if (caller === 0 || inSentence || this.loudRun >= this.startFrames) this.lastLoudAt = nowMs;
      if (
        this.speechStartedAt === undefined &&
        this.loudRun >= this.startFrames
      ) {
        this.speechStartedAt = nowMs;
      }
    } else {
      this.loudRun = 0;
    }
    return this.tick({ nowMs });
  }

  /** Check the clocks (call it periodically: audio may stop arriving). */
  tick({ nowMs }: { nowMs: number }): EndpointDecision | undefined {
    if (this.result) return this.result;
    if (this.speechStartedAt === undefined) {
      if (nowMs - this.startedAt >= this.options.noSpeechTimeoutMs) {
        this.result = { kind: "no_speech" };
      }
      return this.result;
    }
    if (nowMs - this.speechStartedAt >= this.options.maxSpeechMs) {
      this.result = { kind: "speech", reason: "max_duration" };
    } else if (
      nowMs - this.lastLoudAt >=
      (this.openQuietMs ?? this.hangoverMs)
    ) {
      this.result = { kind: "speech", reason: "silence" };
    } else if (
      this.finished &&
      this.openQuietMs === undefined &&
      nowMs - this.lastLoudAt >= this.earlyHangoverMs
    ) {
      this.result = { kind: "speech", reason: "end_of_turn" };
    }
    return this.result;
  }
}
