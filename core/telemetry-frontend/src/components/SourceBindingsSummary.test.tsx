import "@checkstack/test-utils-frontend/setup";
import { describe, it, expect } from "bun:test";
import { render } from "@checkstack/test-utils-frontend";
import { SourceBindingsSummary } from "./SourceBindingsSummary";

describe("SourceBindingsSummary", () => {
  it("renders a badge per bound signal, saying so when a stream is not available", () => {
    const { container } = render(
      <SourceBindingsSummary
        bindings={[
          { signal: "logs", streamId: "log-stream" },
          { signal: "metrics", streamId: "metric-stream" },
        ]}
      />,
    );
    const badges = container.querySelectorAll("[title]");
    expect(badges.length).toBe(2);
    const text = container.textContent ?? "";
    expect(text).toContain("Logs");
    expect(text).toContain("Metrics");
    expect(
      container.querySelector('[title="Logs go to a stream that is not available"]'),
    ).not.toBeNull();
  });

  it("shows the resolved stream name and puts it in the tooltip", () => {
    const { container } = render(
      <SourceBindingsSummary
        bindings={[{ signal: "logs", streamId: "log-stream" }]}
        bindingStreamNames={{ logs: "Payments logs" }}
      />,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("Logs");
    expect(text).toContain("Payments logs");
    // A long name must not squeeze the word next to it into a column of letters.
    expect([...container.querySelectorAll(".shrink-0")].map((el) => el.textContent)).toEqual(["Logs"]);
    expect(
      container.querySelector('[title="Logs go to Payments logs"]'),
    ).not.toBeNull();
  });

  it("never shows a stream id when a name did not resolve", () => {
    const { container } = render(
      <SourceBindingsSummary
        bindings={[{ signal: "metrics", streamId: "metric-stream" }]}
        bindingStreamNames={{ metrics: null }}
      />,
    );
    expect(
      container.querySelector('[title="Metrics go to a stream that is not available"]'),
    ).not.toBeNull();
  });

  it("says so when there are no bindings", () => {
    const { container } = render(<SourceBindingsSummary bindings={[]} />);
    expect(container.textContent).toContain("No stream");
  });
});
