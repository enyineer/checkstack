import { createClientDefinition, proc } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { z } from "zod";
import {
  GetUiPreferencesOutputSchema,
  UiPreferencesUpdateSchema,
} from "./ui-preferences";

// Theme type - matches ThemeProvider's Theme type
export const ThemeSchema = z.enum(["light", "dark", "system"]);
export type Theme = z.infer<typeof ThemeSchema>;

// Theme RPC Contract
// Personal state: every procedure is scoped to the caller and deliberately has
// `access: []` (no capability, nothing to grant).
export const themeContract = {
  // Get current user's theme preference
  // User-only - each user reads their own theme
  getTheme: proc({
    ai: {
      effect: "read",
      description:
        "Get the current user's theme preference (light, dark or system).",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(
    z.object({
      theme: ThemeSchema,
    })
  ),

  // Set current user's theme preference
  // User-only - each user sets their own theme
  setTheme: proc({
    ai: {
      effect: "mutate",
      description:
        "Set the current user's theme preference to light, dark or system.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(
      z.object({
        theme: ThemeSchema.describe("light, dark or system (follow the device)."),
      })
    )
    .output(z.void()),

  // Get current user's interface preferences (density, reduce motion)
  // User-only - each user reads their own preferences
  getUiPreferences: proc({
    ai: {
      effect: "read",
      description:
        "Get the current user's interface preferences: layout density (comfortable or compact), the display time zone for charts and timestamps (local, utc or an IANA zone) and whether reduce motion is on (animations, blurs and transitions turned off). For dark mode or light mode use {{tool:theme.getTheme}}.",
    },
    operationType: "query",
    userType: "user",
    access: [],
  }).output(GetUiPreferencesOutputSchema),

  // Update current user's interface preferences (partial update)
  // User-only - each user changes their own preferences
  setUiPreferences: proc({
    ai: {
      effect: "mutate",
      description:
        "Change the current user's interface preferences: switch layout density between comfortable and compact, set the display time zone for charts and timestamps (local, utc or an IANA zone such as Europe/Berlin), or turn reduce motion on or off. Only the fields you pass change. For dark mode or light mode use {{tool:theme.setTheme}}.",
    },
    operationType: "mutation",
    userType: "user",
    access: [],
  })
    .input(UiPreferencesUpdateSchema)
    .output(GetUiPreferencesOutputSchema),
};

// Export contract type
export type ThemeContract = typeof themeContract;

// Export client definition for type-safe forPlugin usage
// Use: const client = rpcApi.forPlugin(ThemeApi);
export const ThemeApi = createClientDefinition(themeContract, pluginMetadata);
