import { extractErrorMessage } from "@checkstack/common";

/**
 * Run `run` for every item, in order, and throw what failed only at the end: one
 * automation that cannot be handled right now must not cost the others their
 * event, and the queue still has to deliver it again.
 */
export async function forEachSettled<T>({
  items,
  run,
}: {
  items: Iterable<T>;
  run: (item: T) => Promise<void>;
}): Promise<void> {
  const errors: unknown[] = [];
  for (const item of items) {
    try {
      await run(item);
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(
      errors,
      errors.map((error) => extractErrorMessage(error)).join("; "),
    );
  }
}
