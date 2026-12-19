import {
  createFrontendPlugin,
  defineFieldRenderer,
  extensionScope,
  FieldRendererSlot,
} from "@checkstack/frontend-api";
import { browserStepsKind, pluginMetadata } from "@checkstack/healthcheck-browser-common";
import { SecretsApi } from "@checkstack/secrets-common";
import { BrowserStepsField } from "./components/BrowserStepsField";

const ext = extensionScope(pluginMetadata);

/**
 * The browser check editor. It draws the collector's `browserSteps` field as
 * step cards (Chrome Recorder import, element picker, per-step test results);
 * without this plugin the field falls back to a JSON editor, so a check is
 * always editable.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.browser-steps",
      // The secret picker of the import review and of sensitive fields suggests stored names.
      optionalReads: [SecretsApi.contract.listSecretNames],
      ...defineFieldRenderer({ kind: browserStepsKind, component: BrowserStepsField }),
    }),
  ],
});

export { BrowserStepsEditor, type BrowserStepsEditorProps } from "./components/BrowserStepsEditor";
