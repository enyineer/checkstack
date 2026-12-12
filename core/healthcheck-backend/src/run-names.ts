/**
 * Attach each run's check name (`configurationName`) so run lists name the
 * check instead of showing its id. A run of a deleted check keeps no name;
 * the frontend says "Deleted health check" for it.
 */
export function withConfigurationNames<TRun extends { configurationId: string }>({
  runs,
  names,
}: {
  runs: ReadonlyArray<TRun>;
  names: ReadonlyMap<string, string>;
}): Array<TRun & { configurationName?: string }> {
  return runs.map((run) => {
    const configurationName = names.get(run.configurationId);
    return configurationName === undefined ? { ...run } : { ...run, configurationName };
  });
}
