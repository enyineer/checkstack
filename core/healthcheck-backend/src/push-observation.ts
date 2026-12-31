import type { HealthCheckStrategy } from "@checkstack/healthcheck-backend-api";

/**
 * A view of a PUSH strategy whose `createClient` hands out the client built
 * from ONE received observation. The shared collection engine then runs the
 * strategy's collectors exactly as it does for a pulled run (templating,
 * secrets, rules), with the observation standing in for "the connection".
 *
 * The view delegates everything else (config schema, registry metadata) to the
 * strategy, so it is only ever used for the duration of one run.
 */
export function observationStrategy({
  strategy,
  observation,
}: {
  strategy: HealthCheckStrategy;
  observation: unknown;
}): HealthCheckStrategy {
  const { createObservationClient } = strategy;
  if (!createObservationClient) {
    throw new Error(
      `Strategy ${strategy.id} is a push strategy but does not implement createObservationClient.`,
    );
  }
  const view: HealthCheckStrategy = Object.create(strategy);
  view.createClient = async () => createObservationClient.call(strategy, observation);
  return view;
}
