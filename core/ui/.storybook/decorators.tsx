import React from "react";
import type { Decorator, StoryContext } from "@storybook/react";
import { z } from "zod";
import {
  ThemeProvider,
  useTheme,
  type ResolvedTheme,
} from "../src/components/ThemeProvider";
import { ThemePane } from "../stories/support/ThemePane";

const STORAGE_KEY = "checkstack-storybook-theme";

/**
 * The theme picked in the toolbar for everything that asks for it in code
 * (`useTheme()`: the code editor), not only for what reads the CSS tokens. The
 * provider starts from its stored choice, so the picked theme is stored first;
 * a story that calls `setTheme` starts over with the next pick.
 */
function PickedTheme({
  theme,
  children,
}: {
  theme: ResolvedTheme;
  children: React.ReactNode;
}): React.ReactElement {
  React.useState(() => localStorage.setItem(STORAGE_KEY, theme));
  return (
    <ThemeProvider storageKey={STORAGE_KEY} defaultTheme={theme}>
      {children}
    </ThemeProvider>
  );
}

/** Wraps every story in a provider of the picked theme, new for every pick. */
export const withTheme: Decorator = (Story, { globals }) => {
  const theme = globals.theme === "dark" ? "dark" : "light";
  return (
    <PickedTheme key={theme} theme={theme}>
      <Story />
    </PickedTheme>
  );
};

const viewportSchema = z.object({
  globals: z.object({ viewport: z.object({ value: z.string() }) }),
  options: z.record(z.string(), z.object({ styles: z.object({ width: z.string() }) })),
});

/** The window width a story asks for with `globals.viewport`, in pixels. */
function askedWidth({ globals, parameters }: Pick<StoryContext, "globals" | "parameters">): number | undefined {
  const parsed = viewportSchema.safeParse({ globals, options: parameters.viewport?.options });
  if (!parsed.success) return undefined;
  const width = parsed.data.options[parsed.data.globals.viewport.value]?.styles.width;
  return width === undefined ? undefined : Number.parseInt(width, 10);
}

/** What the story runner reads: where the story starts, the theme code sees, the window it needs. */
function StoryContent({
  width,
  widerThanPhone,
  children,
}: {
  width: number | undefined;
  widerThanPhone: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const { resolvedTheme } = useTheme();
  return (
    <div data-story-content data-resolved-theme={resolvedTheme} data-window-width={width} data-wider-than-phone={widerThanPhone || undefined}>
      {children}
    </div>
  );
}

/**
 * The frame around every story.
 *
 * - `parameters.themePane: "dark"`: the story is about one theme and shows it,
 *   whatever the toolbar says.
 * - `parameters.rendersNothing: "why"`: the component is right to draw nothing
 *   here, and a note says so, or the story looks broken. The runner fails a
 *   story that is blank without it, and one that has it but draws something.
 * - `parameters.widerThanPhone: "why"`: the story is about a width no phone has.
 *   Every other story has to fit a 320px window.
 */
export const withStoryFrame: Decorator = (Story, { globals, parameters }) => {
  const reason: unknown = parameters.rendersNothing;
  const pane: unknown = parameters.themePane;
  const story =
    pane === "light" || pane === "dark" ? (
      <ThemePane theme={pane}>
        <Story />
      </ThemePane>
    ) : (
      <Story />
    );
  return (
    <>
      <StoryContent
        width={askedWidth({ globals, parameters })}
        widerThanPhone={typeof parameters.widerThanPhone === "string"}
      >{story}</StoryContent>
      {typeof reason === "string" && (
        <p
          data-renders-nothing
          className="rounded-md border border-dashed border-border-strong bg-card p-3 text-sm text-muted-foreground"
        >
          Draws nothing on purpose. {reason}
        </p>
      )}
    </>
  );
};
