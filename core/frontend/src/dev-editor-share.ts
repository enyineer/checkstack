import { FEDERATION_EDITOR_KEY } from "@checkstack/frontend-api/host/federation-shared";

type RegisterShared = (shared: {
  [key: string]: {
    version: string;
    lib: () => unknown;
    shareConfig: { singleton: boolean; requiredVersion: false };
  };
}) => void;

/**
 * Every runtime plugin consumes the CodeEditor stack from the host
 * (`import: false`), so a remote's container refuses to start when the host
 * does not provide it. A production build provides it through the federation
 * config (`hostShared`), but `vite serve` cannot: an eager share there makes
 * Vite's dependency optimizer crawl the editor's `?worker&url` subtree. So in
 * dev the host registers its own editor module at run time instead, once,
 * before the first remote loads.
 *
 * Returns a function that resolves once the share is registered (a no-op
 * outside dev).
 */
export function createDevEditorShare({
  isDev,
  importEditor,
  registerShared,
}: {
  isDev: boolean;
  importEditor: () => Promise<unknown>;
  registerShared: RegisterShared;
}): () => Promise<void> {
  let registered: Promise<void> | undefined;
  return () => {
    if (!isDev) return Promise.resolve();
    registered ??= importEditor().then((mod) => {
      registerShared({
        [FEDERATION_EDITOR_KEY]: {
          version: "0.0.0",
          lib: () => mod,
          shareConfig: { singleton: true, requiredVersion: false },
        },
      });
    });
    return registered;
  };
}
