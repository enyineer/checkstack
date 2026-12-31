import { describe, expect, it } from "bun:test";
import { type JobDefinition, type WorkerDefinition } from "@checkstack/backend-api";
import { createJobClaims } from "@checkstack/backend-api/host";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { z } from "zod";
import { createPluginJobs } from "./plugin-jobs";

/**
 * `createJobClaims` is what a plugin's unit test runs, `createPluginJobs` what
 * the host runs. Every registration one refuses, the other must refuse too.
 */
const run = async () => {};
const job = (definition: Partial<JobDefinition> & { id: string }): JobDefinition =>
  ({ label: "Job", cron: "0 * * * *", run, ...definition }) as JobDefinition;
const worker = (
  definition: Partial<WorkerDefinition<unknown>> & { id: string },
): WorkerDefinition<unknown> => ({ label: "Worker", payload: z.unknown(), handler: run, staleAfterSeconds: "never", ...definition });

type Step = { job: JobDefinition } | { worker: WorkerDefinition<unknown> };

const CASES: Array<{ name: string; steps: Step[]; refused: boolean }> = [
  { name: "two jobs", steps: [{ job: job({ id: "a" }) }, { job: job({ id: "b" }) }], refused: false },
  { name: "an invalid cron pattern", steps: [{ job: job({ id: "a", cron: "not a cron" }) }], refused: true },
  { name: "an empty id", steps: [{ job: job({ id: "" }) }], refused: true },
  { name: "a repeated job id", steps: [{ job: job({ id: "a" }) }, { job: job({ id: "a" }) }], refused: true },
  {
    name: "a job and a worker with one id",
    steps: [{ job: job({ id: "a" }) }, { worker: worker({ id: "a" }) }],
    refused: true,
  },
  {
    name: "a worker on a job's queue",
    steps: [{ job: job({ id: "a", names: { queue: "q" } }) }, { worker: worker({ id: "b", names: { queue: "q" } }) }],
    refused: true,
  },
  {
    name: "a job on a worker's queue",
    steps: [{ worker: worker({ id: "b", names: { queue: "q" } }) }, { job: job({ id: "a", names: { queue: "q" } }) }],
    refused: true,
  },
  {
    name: "jobs of one queue with one schedule key",
    steps: [{ job: job({ id: "a", names: { queue: "q" } }) }, { job: job({ id: "b", names: { queue: "q" } }) }],
    refused: true,
  },
  {
    name: "jobs of one queue with different retries",
    steps: [
      { job: job({ id: "a", names: { queue: "q", jobId: "1" } }) },
      { job: job({ id: "b", retries: 2, names: { queue: "q", jobId: "2" } }) },
    ],
    refused: true,
  },
  {
    name: "jobs that share a queue properly",
    steps: [
      { job: job({ id: "a", names: { queue: "q", jobId: "1" } }) },
      { job: job({ id: "b", names: { queue: "q", jobId: "2" } }) },
    ],
    refused: false,
  },
];

function refuses(register: () => void): boolean {
  try {
    register();
    return false;
  } catch {
    return true;
  }
}

describe("job and worker rules", () => {
  for (const [index, { name, steps, refused }] of CASES.entries()) {
    it(`${refused ? "refuse" : "accept"} ${name}, in the test harness as on the host`, () => {
      const pluginId = `parity-${index}`;
      const claims = createJobClaims({ pluginId });
      const host = createPluginJobs({
        pluginId,
        queueManager: undefined,
        getLogger: async () => createMockLogger(),
      });
      expect(
        refuses(() => {
          for (const step of steps) {
            if ("job" in step) claims.job(step.job);
            else claims.worker(step.worker);
          }
        }),
      ).toBe(refused);
      expect(
        refuses(() => {
          for (const step of steps) {
            if ("job" in step) host.registerJob(step.job);
            else host.registerWorker(step.worker);
          }
        }),
      ).toBe(refused);
    });
  }
});
