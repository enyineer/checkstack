import React from "react";
import { useTheme, type ResolvedTheme } from "../../src/components/ThemeProvider";
import { createRegisteredContext } from "../../src/utils/registered-context";
import { cn } from "../../src/utils";
import { hexToHslTriple } from "../../src/tokens/color";
import { porcelainCssVariables } from "../../src/tokens/porcelain";

/** The context `ThemeProvider` fills: the same key gives the same context. */
const ThemeContext = createRegisteredContext<ReturnType<typeof useTheme>>("checkstack.ui.theme", {
  theme: "light",
  resolvedTheme: "light",
  setTheme: () => {},
});

/** The theme's tokens as inline custom properties, so they beat the class on `<html>`. */
function themeStyle({ theme }: { theme: ResolvedTheme }): React.CSSProperties {
  const variables = porcelainCssVariables({ theme }).map(({ name, value }) => [
    `--${name}`,
    value.kind === "color" ? hexToHslTriple({ hex: value.hex }) : value.value,
  ]);
  return { colorScheme: theme, ...Object.fromEntries(variables) };
}

/**
 * One theme on a part of the page, whatever the toolbar says: the tokens and
 * `useTheme()` both follow `theme` inside it. A story that shows light and dark
 * side by side needs it, because a `light` class inside a dark page changes
 * nothing. What opens in a portal (menus, dialogs) keeps the page's theme.
 */
export function ThemePane({
  theme,
  className,
  children,
}: {
  theme: ResolvedTheme;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  const value = React.useMemo(
    () => ({ theme, resolvedTheme: theme, setTheme: () => {} }),
    [theme],
  );
  return (
    <ThemeContext.Provider value={value}>
      <div
        data-theme={theme}
        style={themeStyle({ theme })}
        className={cn("rounded-lg border bg-background p-4 text-foreground", className)}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

/** The same content in a light and in a dark pane, side by side. */
export function LightAndDarkPanes({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {(["light", "dark"] as const).map((theme) => (
        <ThemePane key={theme} theme={theme} className={cn("min-w-0", className)}>
          <p className="mb-3 text-xs font-semibold capitalize text-muted-foreground">{theme}</p>
          {children}
        </ThemePane>
      ))}
    </div>
  );
}
