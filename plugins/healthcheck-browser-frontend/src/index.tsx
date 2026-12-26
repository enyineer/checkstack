import {
  createFrontendPlugin,
  defineFieldRenderer,
  extensionScope,
  FieldRendererSlot,
} from "@checkstack/frontend-api";
import { browserStepsKind, pluginMetadata } from "@checkstack/healthcheck-browser-common";
import { secretPickerReads } from "@checkstack/secrets-frontend";
import { BrowserStepsField } from "./components/BrowserStepsField";

const ext = extensionScope({ plugin: pluginMetadata });

/**
 * The browser check editor. It draws the collector's `healthcheck-browser.steps` field as
 * step cards (Chrome Recorder import, element picker, per-step test results);
 * without this plugin the field falls back to a JSON editor, so a check is
 * always editable.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(FieldRendererSlot, {
      id: "field-renderer.browser-steps",
      // The secret picker's "New secret..." asks for the owning team.
      optionalReads: [...secretPickerReads],
      ...defineFieldRenderer({ kind: browserStepsKind, component: BrowserStepsField }),
    }),
  ],
});

export { BrowserStepsEditor, type BrowserStepsEditorProps } from "./components/BrowserStepsEditor";
