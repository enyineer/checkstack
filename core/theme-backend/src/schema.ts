import { boolean, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// User theme + interface preferences (one row per user)
export const userThemePreference = pgTable("user_theme_preference", {
  userId: text("user_id").primaryKey(), // References user from auth system
  theme: text("theme").notNull().default("system"), // 'light', 'dark', or 'system'
  // Interface preferences (getUiPreferences / setUiPreferences). Nullable:
  // NULL means "never saved", so the API returns the default and reports
  // `saved: false` (lets the frontend import a legacy localStorage value once).
  density: text("density"), // 'comfortable' | 'compact'
  reduceMotion: boolean("reduce_motion"),
  // Display time zone: 'local' | 'utc' | IANA zone id. NULL = never saved.
  timeZone: text("time_zone"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
