/**
 * A permissive proxy that records the registration calls made on it.
 *
 * Every property read yields another proxy and every call returns one, so code
 * written against a service or an extension point runs to its end without a
 * real implementation. Calls whose method name looks like a registration
 * (`register*`, `add*`, `contribute`, `defineEntity`) are reported to `record`.
 *
 * Used by `captureRegistrations` in `@checkstack/scripts` (doctor and the
 * registry-id baseline load EVERY backend plugin against it) and by
 * `createTestPlugin({ unprovidedServices: "record" })` in test-utils-backend.
 * Prefer the typed fakes of `createTestPlugin` when a test asserts behaviour.
 */

/** The method names reported to `record`. */
export const REGISTRATION_METHOD = /^(register\w*|add\w*|contribute|defineEntity)$/;

export type RegistrationRecorder = (args: {
  method: string;
  arg: unknown;
}) => void;

export function createRecordingProxy({
  record,
  name = "",
  settled = false,
}: {
  record?: RegistrationRecorder;
  name?: string;
  settled?: boolean;
} = {}): unknown {
  return new Proxy(function () {}, {
    get(_target, prop) {
      if (typeof prop === "symbol") return;
      if (prop === "then") {
        // Awaiting (or `.then`-ing) a proxy yields a settled proxy, which is
        // not thenable itself, so `await` never loops.
        if (settled) return;
        return (resolve?: (value: unknown) => void) => {
          if (typeof resolve === "function") {
            resolve(createRecordingProxy({ record, settled: true }));
          }
          return createRecordingProxy({ record });
        };
      }
      return createRecordingProxy({ record, name: prop });
    },
    apply(_target, _this, args: unknown[]) {
      if (record && REGISTRATION_METHOD.test(name)) {
        record({ method: name, arg: args[0] });
      }
      return createRecordingProxy({ record });
    },
  });
}
