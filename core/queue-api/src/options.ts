import { z } from "zod";
import type {
  ConsumeOptions,
  EnqueueOptions,
  ScheduleRecurringOptions,
} from "./queue";

/** The highest job priority. Higher runs first, `0` is the default. */
export const QUEUE_MAX_PRIORITY = 1000;

/** Longest job id, schedule id or consumer group a backend has to store. */
const MAX_NAME_LENGTH = 1024;

const prioritySchema = z.number().int().min(0).max(QUEUE_MAX_PRIORITY);
const nameSchema = z.string().min(1).max(MAX_NAME_LENGTH);

const enqueueOptionsSchema = z.object({
  priority: prioritySchema.optional(),
  startDelay: z.number().min(0).optional(),
  jobId: nameSchema.optional(),
});

const consumeOptionsSchema = z.object({
  consumerGroup: nameSchema,
  groupLifetime: z.enum(["shared", "instance"]).optional(),
  maxRetries: z.number().int().min(0).max(1000).optional(),
});

function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const recurringOptionsSchema = z
  .object({
    jobId: nameSchema,
    priority: prioritySchema.optional(),
    startDelay: z.number().min(0).optional(),
    intervalSeconds: z.number().positive().optional(),
    cronPattern: z.string().min(1).optional(),
    timezone: z
      .string()
      .min(1)
      .max(100)
      .refine(isTimeZone, { message: "not a time zone" })
      .optional(),
  })
  .refine(
    (options) =>
      (options.intervalSeconds === undefined) !==
      (options.cronPattern === undefined),
    { message: "set either intervalSeconds or cronPattern" },
  )
  .refine(
    (options) =>
      options.timezone === undefined || options.cronPattern !== undefined,
    { message: "a time zone only applies to a cronPattern" },
  );

function assertOptions({
  schema,
  options,
  what,
}: {
  schema: z.ZodType;
  options: unknown;
  what: string;
}): void {
  const parsed = schema.safeParse(options);
  if (parsed.success) return;
  const issues = parsed.error.issues
    .map((issue) =>
      issue.path.length > 0
        ? `${issue.path.join(".")}: ${issue.message}`
        : issue.message,
    )
    .join("; ");
  throw new Error(`Invalid ${what} options: ${issues}`);
}

/**
 * Reject options outside the queue contract. The platform calls these for every
 * queue it hands out, so all backends refuse the same input the same way.
 */
export function assertEnqueueOptions(options: EnqueueOptions | undefined): void {
  if (options === undefined) return;
  assertOptions({ schema: enqueueOptionsSchema, options, what: "enqueue" });
}

/** See {@link assertEnqueueOptions}. */
export function assertConsumeOptions(options: ConsumeOptions): void {
  assertOptions({ schema: consumeOptionsSchema, options, what: "consume" });
}

/** See {@link assertEnqueueOptions}. */
export function assertRecurringOptions(options: ScheduleRecurringOptions): void {
  assertOptions({
    schema: recurringOptionsSchema,
    options,
    what: "scheduleRecurring",
  });
}

/**
 * Seconds to wait before run `failedAttempts + 1`, after `failedAttempts`
 * failures: 2, 4, 8, ... Part of the queue contract, so a backend without its
 * own backoff can use it.
 */
export function retryDelaySeconds({
  failedAttempts,
}: {
  failedAttempts: number;
}): number {
  return 2 ** failedAttempts;
}
