import type {
  SatelliteAssignment,
  SatelliteEnvironment,
} from "@checkstack/satellite-common";

/**
 * One scheduled unit of work: an assignment paired with the ONE environment
 * this timer runs it for, or `null` for an env-less run.
 *
 * The core resolves which environments this satellite is responsible for
 * (narrowing the assignment's set by the satellite's own scoping), so the
 * agent simply runs whatever it is handed - it never decides scope itself.
 */
export interface ScheduledRun {
  assignment: SatelliteAssignment;
  environment: SatelliteEnvironment | null;
}

/**
 * What became of a run. `skipped` means it never got to probe the target (the
 * connection to the core was lost while it waited for its secrets), so it is
 * due again as soon as possible instead of one interval later.
 */
export type RunOutcome = "done" | "skipped";

interface SchedulerConfig {
  onExecute: (
    run: ScheduledRun,
    context: {
      /**
       * Whether the assignment was removed or changed while the run was in
       * progress. Its result then says nothing about today's check.
       */
      isSuperseded: () => boolean;
    },
  ) => Promise<RunOutcome>;
  logger?: {
    info: (msg: string) => void;
    debug: (msg: string) => void;
  };
}

/** One scheduled check; `nextDue` is on the monotonic clock. */
interface Entry {
  run: ScheduledRun;
  nextDue: number;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether this content ran at least once. */
  started: boolean;
  /** Its first run waits until a run of the previous content has ended. */
  waitingForRunning: boolean;
}

/** The longest delay a timer takes; anything above it would fire at once. */
const MAX_TIMER_DELAY_MS = 2 ** 31 - 1;

/** Checks that start together are this far apart, ... */
const START_SPACING_MS = 100;

/** ... but the last of them starts within this window. */
const START_WINDOW_MS = 30_000;

/** How long a skipped run waits before it is tried again. */
const SKIPPED_RETRY_MS = 1000;

/**
 * Local scheduler for satellite health check execution.
 *
 * Runs every assignment on its interval. When assignments are updated, an
 * unchanged one keeps its rhythm, a changed one starts over with the new
 * content, a removed one stops and a new one starts. Checks that come due
 * together are spread out, so a satellite with hundreds of checks does not
 * open every connection and request every secret in the same moment.
 *
 * One check never runs twice at the same time: while a run is in progress its
 * next interval is skipped, and a changed check starts once it has ended.
 */
export class Scheduler {
  private readonly entries = new Map<string, Entry>();
  /** The checks as they were when {@link stop} paused them. */
  private paused = new Map<string, Entry>();
  /** The runs in progress. They outlive an update and a `stop()`. */
  private readonly running = new Map<
    string,
    { run: ScheduledRun; superseded: boolean }
  >();
  private readonly config: SchedulerConfig;

  constructor(config: SchedulerConfig) {
    this.config = config;
  }

  /**
   * Update the set of assignments. Reconciles timers with the new set.
   */
  updateAssignments(assignments: SatelliteAssignment[]): void {
    // One entry per (assignment, environment): a check assigned to three
    // environments runs three times per interval, each reporting its own
    // environment, exactly as the core's local executor fans out.
    const runs = new Map(
      expandRuns(assignments).map((run) => [makeKey(run), run]),
    );

    for (const [key, entry] of this.entries) {
      if (runs.has(key)) continue;
      clearTimeout(entry.timer);
      this.entries.delete(key);
      this.config.logger?.debug(`Stopped scheduler for ${key}`);
    }
    for (const [key, current] of this.running) {
      const next = runs.get(key);
      if (!next || !sameProbe(current.run, next)) current.superseded = true;
    }

    const now = performance.now();
    const due: Entry[] = [];
    for (const [key, run] of runs) {
      const known = this.entries.get(key) ?? this.paused.get(key);
      if (known && sameContent(known.run, run)) {
        this.entries.set(key, known);
        if (known.nextDue <= now) due.push(known);
        continue;
      }
      this.config.logger?.debug(
        `Starting scheduler for ${key} (every ${run.assignment.intervalSeconds}s)`,
      );
      if (known) clearTimeout(known.timer);
      const entry: Entry = {
        run,
        nextDue: now,
        timer: undefined,
        started: false,
        waitingForRunning: false,
      };
      this.entries.set(key, entry);
      due.push(entry);
    }
    this.paused.clear();

    const spacing = Math.min(START_SPACING_MS, START_WINDOW_MS / due.length);
    for (const [index, entry] of due.entries()) {
      entry.nextDue = now + Math.min(index * spacing, intervalMs(entry));
    }
    for (const [key, entry] of this.entries) this.arm({ key, entry });

    this.config.logger?.info(
      `Scheduler updated: ${this.entries.size} active check(s)`,
    );
  }

  /**
   * Stop all timers, until the next {@link updateAssignments}. A check that is
   * unchanged then keeps its rhythm, so a reconnect does not run it early.
   */
  stop(): void {
    for (const [key, entry] of this.entries) {
      clearTimeout(entry.timer);
      entry.timer = undefined;
      this.paused.set(key, entry);
    }
    this.entries.clear();
  }

  /** Number of active timers */
  get activeCount(): number {
    return this.entries.size;
  }

  private arm({ key, entry }: { key: string; entry: Entry }): void {
    clearTimeout(entry.timer);
    const wait = Math.max(0, entry.nextDue - performance.now());
    entry.timer = setTimeout(
      () => {
        if (entry.nextDue > performance.now()) this.arm({ key, entry });
        else this.fire({ key, entry });
      },
      Math.min(Math.ceil(wait), MAX_TIMER_DELAY_MS),
    );
  }

  private fire({ key, entry }: { key: string; entry: Entry }): void {
    const now = performance.now();
    // From the time it was due, so runs do not drift; from now when the
    // process was suspended and whole intervals were missed.
    entry.nextDue += intervalMs(entry);
    if (entry.nextDue <= now) entry.nextDue = now + intervalMs(entry);
    this.arm({ key, entry });

    if (this.running.has(key)) {
      entry.waitingForRunning = !entry.started;
      this.config.logger?.debug(
        `${key} is still running; ${entry.started ? "skipping this interval" : "the changed check starts after it"}`,
      );
      return;
    }
    entry.started = true;
    void this.execute({ key, entry });
  }

  private async execute({
    key,
    entry,
  }: {
    key: string;
    entry: Entry;
  }): Promise<void> {
    const current = { run: entry.run, superseded: false };
    this.running.set(key, current);
    let outcome: RunOutcome = "done";
    try {
      outcome = await this.config.onExecute(entry.run, {
        isSuperseded: () => current.superseded,
      });
    } finally {
      this.running.delete(key);
      this.afterRun({ key, outcome });
    }
  }

  private afterRun({
    key,
    outcome,
  }: {
    key: string;
    outcome: RunOutcome;
  }): void {
    const active = this.entries.get(key);
    const entry = active ?? this.paused.get(key);
    if (!entry) return;
    const waiting = entry.waitingForRunning;
    entry.waitingForRunning = false;
    if (outcome === "skipped") {
      entry.nextDue = performance.now() + SKIPPED_RETRY_MS;
    } else if (waiting) {
      entry.nextDue = performance.now();
    } else {
      return;
    }
    if (active) this.arm({ key, entry });
  }
}

function intervalMs(entry: Entry): number {
  return entry.run.assignment.intervalSeconds * 1000;
}

/** Whether two runs are the same, interval included. */
function sameContent(a: ScheduledRun, b: ScheduledRun): boolean {
  // The list of ALL environments is not part of this one's run.
  const content = ({ assignment, environment }: ScheduledRun) => ({
    environment,
    assignment: { ...assignment, environments: undefined },
  });
  return Bun.deepEquals(content(a), content(b));
}

/** Whether two runs probe the same thing; how often they do does not matter. */
function sameProbe(a: ScheduledRun, b: ScheduledRun): boolean {
  const { intervalSeconds } = a.assignment;
  return sameContent(a, {
    ...b,
    assignment: { ...b.assignment, intervalSeconds },
  });
}

/**
 * Unique key per scheduled run. The environment is part of it, so adding or
 * removing an environment starts/stops exactly that one timer and leaves the
 * others running.
 */
function makeKey({ assignment, environment }: ScheduledRun): string {
  return `${assignment.configId}:${assignment.systemId}:${environment?.id ?? "<none>"}`;
}

/**
 * Expand assignments into one run per environment.
 *
 * An assignment with no environments - an older core that sends none, a system
 * with none, or a satellite scoped out with `[]` - yields a single env-less
 * run, which is exactly the pre-fan-out behavior.
 */
export function expandRuns(
  assignments: SatelliteAssignment[],
): ScheduledRun[] {
  return assignments.flatMap((assignment): ScheduledRun[] => {
    const environments = assignment.environments ?? [];
    return environments.length === 0
      ? [{ assignment, environment: null }]
      : environments.map((environment) => ({ assignment, environment }));
  });
}
