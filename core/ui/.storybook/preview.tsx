import type { Preview } from "@storybook/react";
import { withThemeByClassName } from "@storybook/addon-themes";
import React from "react";
import { MemoryRouter } from "react-router";
import {
  ApiRegistryBuilder,
  ApiProvider,
  accessApiRef,
} from "@checkstack/frontend-api";
import { ThemeProvider } from "../src/components/ThemeProvider";
import { ToastProvider } from "../src/components/ToastProvider";
import { ConfirmProvider } from "../src/components/ConfirmProvider";
import { PerformanceProvider } from "../src/components/PerformanceProvider";
import { mockAccessApi } from "./mock-access-api";
import { porcelainTokens } from "../src/tokens/porcelain";
import "./preview.css";

const apiRegistry = new ApiRegistryBuilder()
  .register(accessApiRef, mockAccessApi)
  .build();

const preview: Preview = {
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    backgrounds: {
      default: "app",
      values: [
        // Porcelain ground (light / dark), from src/tokens/porcelain.ts.
        { name: "app", value: porcelainTokens.light.ground },
        { name: "app-dark", value: porcelainTokens.dark.ground },
      ],
    },
    layout: "padded",
    // Accessibility violations fail `bun run storybook:test` (the addon's own
    // default only reports them). There is no per-story opt-out: fix the
    // component or the story instead.
    a11y: { test: "error" },
    options: {
      storySort: {
        order: [
          "Introduction",
          "Foundations",
          "Components",
          ["Inputs", "Display", "Feedback", "Navigation", "Overlays", "Forms", "Layout", "Data"],
        ],
      },
    },
  },
  decorators: [
    withThemeByClassName({
      themes: {
        light: "light",
        dark: "dark",
      },
      defaultTheme: "light",
    }),
    (Story, { globals }) => (
      <MemoryRouter>
        <ApiProvider registry={apiRegistry}>
          {/* Forced, so a component that asks useTheme() (the code editor) follows the toolbar too. */}
          <ThemeProvider
            forcedTheme={globals.theme === "dark" ? "dark" : "light"}
            storageKey="checkstack-storybook-theme"
          >
            <ToastProvider>
              <PerformanceProvider>
                {/* Mounted once by the app shell; components call useConfirm(). */}
                <ConfirmProvider>
                  <div className="bg-background text-foreground p-4">
                    <Story />
                  </div>
                </ConfirmProvider>
              </PerformanceProvider>
            </ToastProvider>
          </ThemeProvider>
        </ApiProvider>
      </MemoryRouter>
    ),
  ],
};

export default preview;
