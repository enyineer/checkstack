import type { Preview } from "@storybook/react";
import { withThemeByClassName } from "@storybook/addon-themes";
import { MINIMAL_VIEWPORTS } from "storybook/viewport";
import React from "react";
import { MemoryRouter } from "react-router";
import {
  ApiRegistryBuilder,
  ApiProvider,
  accessApiRef,
} from "@checkstack/frontend-api";
import { ToastProvider } from "../src/components/ToastProvider";
import { ConfirmProvider } from "../src/components/ConfirmProvider";
import { PerformanceProvider } from "../src/components/PerformanceProvider";
import { withStoryFrame, withTheme } from "./decorators";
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
    // `globals: { viewport: { value: "wide" } }` for a story that needs the room;
    // the story runner opens it in that size, too.
    viewport: {
      options: {
        ...MINIMAL_VIEWPORTS,
        phone: { name: "Phone (390)", styles: { width: "390px", height: "844px" }, type: "mobile" },
        wide: { name: "Wide desktop (1440)", styles: { width: "1440px", height: "900px" }, type: "desktop" },
      },
    },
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
  // Innermost first: the last one is the outer frame.
  decorators: [
    withStoryFrame,
    (Story) => (
      <MemoryRouter>
        <ApiProvider registry={apiRegistry}>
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
        </ApiProvider>
      </MemoryRouter>
    ),
    withTheme,
    // The theme switch in the toolbar; it also sets the class on <html>.
    withThemeByClassName({
      themes: {
        light: "light",
        dark: "dark",
      },
      defaultTheme: "light",
    }),
  ],
};

export default preview;
