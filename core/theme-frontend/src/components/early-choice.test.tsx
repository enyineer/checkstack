import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, mockApi, renderPlugin, waitFor } from "@checkstack/test-utils-frontend";
import { ThemeApi, type UiPreferences } from "@checkstack/theme-common";
import { DensityProvider, PerformanceProvider, ThemeProvider } from "@checkstack/ui";
import { forgetChoices } from "../hooks/early-choices";
import { AppearancePage } from "./AppearancePage";
import { ThemeSynchronizer } from "./ThemeSynchronizer";
import { UiPreferencesSynchronizer } from "./UiPreferencesSynchronizer";

/** The page is usable before the stored preferences have arrived. */
const renderPage = async () => {
  const theme = Promise.withResolvers<{ theme: "light" | "dark" | "system" }>();
  const preferences = Promise.withResolvers<UiPreferences & { saved: boolean }>();
  const view = await renderPlugin({
    ui: (
      <ThemeProvider>
        <DensityProvider>
          <PerformanceProvider>
            <ThemeSynchronizer />
            <UiPreferencesSynchronizer />
            <AppearancePage />
          </PerformanceProvider>
        </DensityProvider>
      </ThemeProvider>
    ),
    apis: [
      mockApi(ThemeApi, {
        getTheme: () => theme.promise,
        getUiPreferences: () => preferences.promise,
        setTheme: async () => {},
        setUiPreferences: () => preferences.promise,
      }),
    ],
  });
  const checked = (name: string) => view.getByRole("radio", { name }).getAttribute("aria-checked");
  const called = (procedure: string) => view.calls.some((call) => call.procedure === procedure);
  await waitFor(() => expect(called("getTheme") && called("getUiPreferences")).toBe(true));
  const arrive = () => {
    theme.resolve({ theme: "light" });
    preferences.resolve({ density: "comfortable", reduceMotion: true, timeZone: "local", saved: true });
  };
  return { view, checked, arrive };
};

describe("a preference chosen before the stored ones arrive", () => {
  afterEach(() => {
    cleanup();
    forgetChoices();
    localStorage.clear();
  });

  it("stays as chosen, and the others still apply", async () => {
    const { view, checked, arrive } = await renderPage();
    fireEvent.click(view.getByRole("radio", { name: "Dark" }));
    fireEvent.click(view.getByRole("radio", { name: "Compact" }));
    arrive();
    await waitFor(() =>
      expect(view.getByRole("switch", { name: "Reduce motion" }).getAttribute("aria-checked")).toBe("true"),
    );
    expect(checked("Dark")).toBe("true");
    expect(checked("Compact")).toBe("true");
  });

  it("is replaced by the stored one when nothing was chosen", async () => {
    const { checked, arrive } = await renderPage();
    expect(checked("Light")).toBe("false");
    arrive();
    await waitFor(() => expect(checked("Light")).toBe("true"));
  });
});
