/**
 * Runs tasks one after the other, in the order they were handed in. For a
 * protocol that carries one dialog at a time over one connection: the items of
 * a check run in parallel, so without this their commands mix on the wire. A
 * failed task does not stop the ones after it.
 */
export function createSerialQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return (task) => {
    const run = tail.then(task);
    tail = run.catch(() => {});
    return run;
  };
}
