import { ORPCError } from "@orpc/server";

/**
 * Gate the log, metric and trace stream plugins call before persisting a
 * stream's `environmentId`. `null` / `undefined` (no environment, or leave
 * unchanged) always pass; any other id must be one the catalog knows.
 */
export type EnvironmentValidator = (args: {
  environmentId: string | null | undefined;
}) => Promise<void>;

/**
 * Build an {@link EnvironmentValidator}. The platform does not know about
 * environments (the catalog owns them), so the owning plugin supplies
 * `environmentExists`, typically a catalog `getEnvironment` read that maps a
 * NOT_FOUND answer to `false`.
 */
export function createEnvironmentValidator({
  environmentExists,
}: {
  environmentExists: (environmentId: string) => Promise<boolean>;
}): EnvironmentValidator {
  return async ({ environmentId }) => {
    if (environmentId === null || environmentId === undefined) return;
    if (await environmentExists(environmentId)) return;
    throw new ORPCError("BAD_REQUEST", {
      message: `Unknown environment "${environmentId}". Pick an environment that exists in the catalog, or clear the field to show the stream in every environment.`,
    });
  };
}

/** A validator that accepts every id (tests, or no catalog client wired). */
export const acceptAnyEnvironment: EnvironmentValidator = async () => {};
