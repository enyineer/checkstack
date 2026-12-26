/**
 * Test helper: give a fake `DependencyService` the `inTransaction` the shared
 * write path needs. The callback runs against the fake itself with a stub `tx`
 * (there is no database), mirroring how the real service hands a tx-bound twin
 * to `run`. Used only by unit tests.
 */
export function withInTransactionFake<T extends object>(
  service: T,
): T & {
  inTransaction: (args: {
    run: (args: { tx: never; store: never }) => Promise<unknown>;
  }) => Promise<unknown>;
} {
  const faked = service as T & {
    inTransaction: (args: {
      run: (args: { tx: never; store: never }) => Promise<unknown>;
    }) => Promise<unknown>;
  };
  faked.inTransaction = ({ run }) =>
    run({ tx: { execute: async () => {} } as never, store: faked as never });
  return faked;
}
