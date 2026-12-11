/**
 * The health check editor's own fields, declared once from the create
 * contract so the editor, the quick start dialog, the AI propose tool and
 * GitOps read the same labels, bounds and presets.
 */
import { defineForm } from "@checkstack/common";
import { CreateHealthCheckConfigurationSchema } from "./schemas";

/** The check's name ("What to check"). */
export const healthCheckNameForm = defineForm(
  CreateHealthCheckConfigurationSchema.pick({ name: true }),
);

/** How often the check runs ("Where it runs"). */
export const healthCheckScheduleForm = defineForm(
  CreateHealthCheckConfigurationSchema.pick({ intervalSeconds: true }),
);
