import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { defineMessages } from "@checkstack/common";
import { TextResolverProvider, useText } from "./use-text";

const messages = defineMessages({
  plugin: { pluginId: "demo" },
  messages: { title: "Systems" },
});

function Label({ text }: { text: Parameters<ReturnType<typeof useText>>[0] }) {
  const t = useText();
  return <span data-testid="label">{t(text)}</span>;
}

describe("useText", () => {
  it("renders a plain string unchanged", () => {
    const { getByTestId } = render(<Label text="Incidents" />);
    expect(getByTestId("label").textContent).toBe("Incidents");
  });

  it("renders the English default of a message ref without a provider", () => {
    const { getByTestId } = render(<Label text={messages.title} />);
    expect(getByTestId("label").textContent).toBe("Systems");
  });

  it("lets a provider translate by message key", () => {
    const catalog: Record<string, string> = { "demo.title": "Systeme" };
    const { getByTestId } = render(
      <TextResolverProvider
        resolver={(text) =>
          typeof text === "string" ? text : (catalog[text.key] ?? text.default)
        }
      >
        <Label text={messages.title} />
      </TextResolverProvider>,
    );
    expect(getByTestId("label").textContent).toBe("Systeme");
  });
});

describe("useText with a StoredText", () => {
  it("fills stored params into the default", () => {
    const { getByTestId } = render(
      <Label text={{ key: "demo.n", default: "{count} items", params: { count: 3 } }} />,
    );
    expect(getByTestId("label").textContent).toBe("3 items");
  });

  it("translates the key first, then fills params", () => {
    const catalog: Record<string, string> = { "demo.n": "{count} Elemente" };
    const { getByTestId } = render(
      <TextResolverProvider
        resolver={(text) =>
          typeof text === "string" ? text : (catalog[text.key] ?? text.default)
        }
      >
        <Label text={{ key: "demo.n", default: "{count} items", params: { count: 3 } }} />
      </TextResolverProvider>,
    );
    expect(getByTestId("label").textContent).toBe("3 Elemente");
  });
});
