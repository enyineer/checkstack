// Registers Happy DOM globals + Testing Library cleanup. Imported directly so
// the test has a DOM under both the package-scoped and root test runners.
import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect, mock } from "bun:test";
import { render } from "@checkstack/test-utils-frontend";
import type { SourceTypeDescriptor } from "@checkstack/telemetry-common";
import { SourceTypeCatalog, groupSourceTypesBySignal } from "./SourceTypeCatalog";

const descriptor = (
  over: Partial<SourceTypeDescriptor> & { id: string },
): SourceTypeDescriptor => ({
  ownerPluginId: "demo",
  displayName: over.id,
  description: "",
  signals: ["logs"],
  modes: ["webhook"],
  configSchema: { type: "object", properties: {} },
  supportsSatellite: false,
  ...over,
});

describe("SourceTypeCatalog", () => {
  it("renders a card per type that says who does the work", () => {
    const { container } = render(
      <SourceTypeCatalog
        sourceTypes={[
          descriptor({
            id: "demo.poller",
            displayName: "Poller",
            modes: ["pull"],
            signals: ["metrics"],
          }),
          descriptor({ id: "demo.hook", displayName: "Hook" }),
        ]}
        onSelect={() => {}}
      />,
    );
    const buttons = container.querySelectorAll("button");
    expect(buttons.length).toBe(2);
    const text = container.textContent ?? "";
    expect(text).toContain("Poller");
    expect(text).toContain("Hook");
    expect(text).toContain("Checkstack fetches it");
    expect(text).toContain("You send it");
    // The words of the plugin API stay out of it, and nothing is cut.
    expect(text).not.toMatch(/pull|push|webhook|listener|derive/i);
    expect(container.querySelector("[class*=line-clamp]")).toBeNull();
    // Several signals: the cards sit under signal headings instead of badges.
    expect(text).toContain("Metrics");
  });

  it("calls onSelect with the picked descriptor", () => {
    const onSelect = mock((_: SourceTypeDescriptor) => {});
    const { container } = render(
      <SourceTypeCatalog
        sourceTypes={[
          descriptor({ id: "demo.a", displayName: "Alpha" }),
          descriptor({ id: "demo.hook", displayName: "Hook" }),
        ]}
        onSelect={onSelect}
      />,
    );
    const hookButton = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Hook"),
    );
    hookButton?.click();
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect.mock.calls[0]?.[0]?.id).toBe("demo.hook");
  });

  it("marks the picked type as checked", () => {
    const { container } = render(
      <SourceTypeCatalog
        sourceTypes={[
          descriptor({ id: "demo.a", displayName: "Alpha" }),
          descriptor({ id: "demo.hook", displayName: "Hook" }),
        ]}
        selectedId="demo.hook"
        onSelect={() => {}}
      />,
    );
    const checked = Array.from(container.querySelectorAll("button")).map((b) =>
      b.getAttribute("aria-checked"),
    );
    expect(checked).toEqual(["false", "true"]);
  });
});

describe("groupSourceTypesBySignal", () => {
  it("groups by the primary signal in a fixed order", () => {
    const groups = groupSourceTypesBySignal({
      sourceTypes: [
        descriptor({ id: "t", signals: ["traces"] }),
        descriptor({ id: "l", signals: ["logs"] }),
        descriptor({ id: "m", signals: ["metrics"] }),
      ],
    });
    expect(groups.map((group) => group.heading)).toEqual(["Logs", "Metrics", "Traces"]);
  });
});
