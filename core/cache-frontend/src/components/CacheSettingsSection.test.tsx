import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { CacheApi, cacheAccess, type CachePluginDto } from "@checkstack/cache-common";
import {
  act,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { CacheSettingsSection } from "./CacheSettingsSection";

afterEach(() => cleanup());

const plugin = (over: Partial<CachePluginDto> & Pick<CachePluginDto, "id" | "label">) => ({
  capabilities: { distributed: false, persistent: false, stats: true, listEntries: true },
  isDefault: true,
  configVersion: 1,
  configSchema: {
    type: "object",
    properties: { maxEntries: { type: "number", title: "Most entries" } },
  },
  ...over,
});

const memory = plugin({ id: "memory", label: "In-memory cache" });

const renderSection = ({
  plugins = [memory],
  keyCount = 1234,
  unavailable = false,
}: {
  plugins?: CachePluginDto[];
  keyCount?: number | null;
  unavailable?: boolean;
} = {}) => {
  const listed: number[] = [];
  const api = mockApi(CacheApi, {
    getPlugins: async () => plugins,
    getConfiguration: async () => ({
      pluginId: "memory",
      config: { maxEntries: 10 },
      storedSecretFields: [],
      status: unavailable ? ("unavailable" as const) : ("active" as const),
      ...(unavailable ? { unavailableReason: "The backend 'memory' is gone." } : {}),
    }),
    getRuntimeStats: async () => ({
      pluginId: "memory",
      keyCount,
      sizeBytes: keyCount === null ? null : 2_100_000,
      hits: keyCount === null ? null : 90,
      misses: keyCount === null ? null : 10,
      scope: "instance" as const,
    }),
    listEntries: async () => {
      listed.push(1);
      return {
        supported: true,
        items: [{ key: "a:b", byteSize: 10, expiresAt: new Date(Date.now() + 300_500) }],
        total: 1,
        hasMore: false,
      };
    },
  });
  return renderPlugin({
    ui: <CacheSettingsSection />,
    as: userPersona({ rules: [cacheAccess.settings.manage.qualifiedId] }),
    apis: [api],
  }).then((view) => ({ view, listed }));
};

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
const typeInto = (input: HTMLElement, value: string) => {
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
};

describe("CacheSettingsSection", () => {
  it("names the cache in use, never its id or an unknown plugin", async () => {
    const { view } = await renderSection();
    expect(await view.findByText(/You use: In-memory cache\./)).toBeTruthy();
    expect(view.container.textContent).not.toContain("Unknown");
  });

  it("says so in words when the cache in use is not installed any more", async () => {
    const { view } = await renderSection({ plugins: [] });
    expect(await view.findByText(/You use: a cache that is not installed\./)).toBeTruthy();
  });

  it("starts with one state and shows exactly one box", async () => {
    const { view } = await renderSection();
    expect(await view.findByText("Working, 1,234 entries")).toBeTruthy();
    expect(await view.findByText("Each server has its own cache")).toBeTruthy();
    expect(view.getAllByRole("alert")).toHaveLength(1);
  });

  it("shows one box, and no figures, for a cache that is not working", async () => {
    const { view } = await renderSection({ unavailable: true });
    expect(await view.findByText("Not working")).toBeTruthy();
    expect(view.getAllByRole("alert")).toHaveLength(1);
    expect(view.queryByText("Hit rate")).toBeNull();
  });

  it("does not show tiles full of hyphens for a cache that counts nothing", async () => {
    const { view } = await renderSection({ keyCount: null });
    expect(await view.findByText("This cache does not report any numbers.")).toBeTruthy();
    expect(view.queryByText("Hit rate")).toBeNull();
  });

  it("keeps the entries under Advanced and reads them only when it is opened", async () => {
    const { view, listed } = await renderSection();
    const advanced = await view.findByRole("button", { name: /Advanced/ });
    expect(listed).toHaveLength(0);
    fireEvent.click(advanced);
    expect(await view.findByRole("columnheader", { name: "Expires in" })).toBeTruthy();
    expect(view.queryByRole("columnheader", { name: "TTL" })).toBeNull();
  });

  it("can be tested before saving, and says what saving does to the cached data", async () => {
    const { view } = await renderSection();
    const field = await view.findByLabelText(/Most entries/);
    expect(view.queryByText(/the cache starts empty/)).toBeNull();
    typeInto(field, "20");
    expect(await view.findByText(/When you save, the cache starts empty/)).toBeTruthy();
    expect(view.getByRole("button", { name: "Run test" }).hasAttribute("disabled")).toBe(false);
  });
});
