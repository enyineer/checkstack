import { useEffect, useReducer } from "react";
import { useSignal, useSignalReconnected } from "@checkstack/signal-frontend";
import { PLUGIN_INSTALLED, PLUGIN_DEREGISTERED } from "@checkstack/signal-common/host";
import { pluginRegistry } from "@checkstack/frontend-api";
import {
  loadSinglePlugin,
  syncRemotePlugins,
  unloadPlugin,
} from "../plugin-loader";

/** The loader operations the lifecycle signals drive (injectable for tests). */
export interface PluginLifecycleLoader {
  loadSinglePlugin: (args: {
    packageName: string;
    version?: string;
  }) => Promise<void>;
  unloadPlugin: (args: { packageName: string }) => void;
}

/**
 * Handlers for the plugin lifecycle signals. Both carry the npm PACKAGE name of
 * the frontend remote: loading resolves `/assets/plugins/<packageName>/`, and
 * unloading maps the package back to the plugin id this browser registered.
 */
export function createPluginLifecycleHandlers({
  loader,
}: {
  loader: PluginLifecycleLoader;
}) {
  return {
    async onInstalled({
      packageName,
      version,
    }: {
      packageName: string;
      version?: string;
    }): Promise<void> {
      console.log(`Received PLUGIN_INSTALLED signal for: ${packageName}`);
      try {
        // The loader ignores a version this browser already runs.
        await loader.loadSinglePlugin({ packageName, version });
      } catch (error) {
        console.error(`Failed to load plugin ${packageName}:`, error);
      }
    },
    onDeregistered({ packageName }: { packageName: string }): void {
      console.log(`Received PLUGIN_DEREGISTERED signal for: ${packageName}`);
      loader.unloadPlugin({ packageName });
    },
  };
}

const defaultHandlers = createPluginLifecycleHandlers({
  loader: { loadSinglePlugin, unloadPlugin },
});

/**
 * Hook that listens to plugin lifecycle signals and dynamically loads/unloads plugins.
 * Must be used within SignalProvider context.
 *
 * Returns the current registry version to trigger re-renders when plugins change.
 */
export function usePluginLifecycle(): { version: number } {
  // Force re-render when registry changes
  const [, forceUpdate] = useReducer((x: number) => x + 1, 0);

  // Subscribe to registry changes
  useEffect(() => {
    return pluginRegistry.subscribe(forceUpdate);
  }, []);

  useSignal(PLUGIN_INSTALLED, defaultHandlers.onInstalled);
  useSignal(PLUGIN_DEREGISTERED, defaultHandlers.onDeregistered);
  // Neither signal is repeated for a browser that was not connected.
  useSignalReconnected(() => void syncRemotePlugins());

  return { version: pluginRegistry.getVersion() };
}
