import { createBackendPlugin } from "@checkstack/backend-api";
import { pluginMetadata } from "@checkstack/embed-common";

/**
 * The embed platform backend.
 *
 * P1-freeze: a compiling skeleton. The plugin registers NOTHING yet. P1a wires
 * the widget registry behind `widgetExtensionPoint`, the read router for
 * `embedContract`, the per-surface admin toggles and the versioned JSON Schema
 * endpoint here.
 */
export default createBackendPlugin({
  metadata: pluginMetadata,
  register() {
    // Intentionally empty in P1-freeze.
  },
});
