/**
 * Pauses deliveries to a plugin while another version of it takes over.
 *
 * Between the teardown of the old version and the start of the new one, a queue
 * consumer of this process can still be handed a job or a hook event for the
 * plugin. Nobody is there to run it, and dropping it would lose it for the whole
 * cluster. So the consumer waits here until the switch is done (or was undone)
 * and then hands the job to whichever version is running.
 *
 * Process-local on purpose: it guards the moment THIS process switches.
 */
const holds = new Map<string, { promise: Promise<void>; release: () => void }>();

/** Start holding. Holding twice is one hold. */
export function holdDeliveries({ pluginId }: { pluginId: string }): void {
  if (holds.has(pluginId)) return;
  const { promise, resolve } = Promise.withResolvers<void>();
  holds.set(pluginId, { promise, release: resolve });
}

/** Let everything that waited go on. */
export function releaseDeliveries({ pluginId }: { pluginId: string }): void {
  const hold = holds.get(pluginId);
  holds.delete(pluginId);
  hold?.release();
}

/** Resolves at once, unless the plugin is being switched. */
export async function whenDeliverable({
  pluginId,
}: {
  pluginId: string;
}): Promise<void> {
  await holds.get(pluginId)?.promise;
}
