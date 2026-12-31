/**
 * The ONE authorization step behind every per-run read (`getRunById`,
 * `getRunCaptures`): load the run, authorize against ITS OWN configuration and
 * system (the anchor cannot be spoofed through input), then read. An
 * unauthorized caller gets the same explicit `null` as a missing run, so run ids
 * do not leak existence (and the response is never an empty body).
 */
export async function readAuthorizedRun<
  R extends { configurationId: string; systemId: string },
  T,
>({
  runId,
  getRun,
  canRead,
  read,
}: {
  runId: string;
  getRun: (runId: string) => Promise<R | undefined>;
  canRead: (scope: {
    configurationId: string;
    systemId: string;
  }) => Promise<boolean>;
  /** Produce the answer from the authorized run. */
  read: (run: R) => Promise<T | undefined> | T | undefined;
}): Promise<T | null> {
  const run = await getRun(runId);
  if (!run) return null;
  const allowed = await canRead({
    configurationId: run.configurationId,
    systemId: run.systemId,
  });
  if (!allowed) return null;
  return (await read(run)) ?? null;
}
