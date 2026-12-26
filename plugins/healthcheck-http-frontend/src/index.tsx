import {
  FieldRendererSlot,
  createFrontendPlugin,
  createSlotExtension,
  defineFieldRenderer,
} from "@checkstack/frontend-api";
import { httpStepsKind, pluginMetadata } from "@checkstack/healthcheck-http-common";
import { secretPickerReads } from "@checkstack/secrets-frontend";
import { HttpStepsField } from "./HttpStepsField";

/**
 * The HTTP flow's step editor: replaces the JSON text editor of the `steps`
 * field (field kind `healthcheck-http.steps`) with cards, a step panel and test results.
 */
export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    createSlotExtension(FieldRendererSlot, {
      id: "healthcheck-http.field-renderer.steps",
      // The secret picker's "New secret..." asks for the owning team.
      optionalReads: [...secretPickerReads],
      ...defineFieldRenderer({ kind: httpStepsKind, component: HttpStepsField }),
    }),
  ],
});
