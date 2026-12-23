import "@checkstack/test-dom-setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { StatusGlyph } from "./StatusGlyph";
import { StatusBadge } from "./StatusBadge";
import { HeartbeatStrip } from "./HeartbeatStrip";
import { SloScale } from "./SloScale";
import { GraduatedScale } from "./GraduatedScale";
import { SystemChip } from "./SystemChip";
import { KpiValue } from "./KpiValue";
import { CountPill } from "./CountPill";
import { FreshnessIndicator } from "./FreshnessIndicator";


describe("StatusGlyph", () => {
  it("is decorative without a label and an image with one", () => {
    const { container, rerender } = render(<StatusGlyph status="up" />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-hidden")).toBe("true");
    rerender(<StatusGlyph status="down" label="Down" />);
    const labelled = container.querySelector("svg");
    expect(labelled?.getAttribute("role")).toBe("img");
    expect(labelled?.getAttribute("aria-label")).toBe("Down");
    expect(labelled?.querySelector("polygon")).not.toBeNull();
  });

  it("draws the right shape per status", () => {
    const shapes = (status: Parameters<typeof StatusGlyph>[0]["status"]) =>
      render(<StatusGlyph status={status} />).container.querySelector("svg");
    expect(shapes("nodata")?.querySelector("rect")?.getAttribute("stroke-dasharray")).toBe("2 1.5");
    expect(shapes("maintenance")?.querySelectorAll("line")).toHaveLength(4);
    expect(shapes("paused")?.querySelectorAll("rect")).toHaveLength(2);
    expect(shapes("degraded")?.querySelectorAll("rect")).toHaveLength(2);
  });

  it("renders nothing for neutral", () => {
    const { container } = render(<StatusGlyph status="neutral" />);
    expect(container.querySelector("svg")).toBeNull();
  });

  it("sizes the glyph", () => {
    const { container } = render(<StatusGlyph status="up" size={16} />);
    expect(container.querySelector("svg")?.getAttribute("width")).toBe("16");
  });
});

describe("StatusBadge", () => {
  it("shows glyph + default word with the AA text colour and no tint", () => {
    const { container, getByText } = render(<StatusBadge status="degraded" />);
    expect(getByText("Degraded")).toBeDefined();
    const root = container.firstElementChild;
    expect(root?.className).toContain("text-status-degraded-text");
    expect(root?.className).not.toMatch(/\bbg-status/);
    expect(container.querySelector("svg")).not.toBeNull();
  });

  it("accepts a custom label", () => {
    const { getByText } = render(<StatusBadge status="down" label="Error" />);
    expect(getByText("Error")).toBeDefined();
  });

  it("renders neutral as a word without a glyph", () => {
    const { container, getByText } = render(
      <StatusBadge status="neutral" label="Investigating" />,
    );
    expect(getByText("Investigating")).toBeDefined();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("renders glyph + word instead of a tinted pill with a dot", () => {
    const { container, getByText } = render(<StatusBadge status="degraded" size="sm" label="Major" />);
    expect(getByText("Major")).toBeDefined();
    const root = container.firstElementChild;
    expect(root?.getAttribute("data-status")).toBe("degraded");
    expect(root?.className).not.toContain("rounded-full");
    expect(root?.querySelector("svg")).not.toBeNull();
  });

  it("maps info and neutral to a word only", () => {
    const { container } = render(<StatusBadge status="neutral" size="sm" label="Scheduled" />);
    expect(container.querySelector("svg")).toBeNull();
  });
});

describe("HeartbeatStrip", () => {
  const buckets = [
    { status: "up" as const, start: new Date(0), end: new Date(3_600_000) },
    { status: "degraded" as const, start: new Date(3_600_000), end: new Date(7_200_000) },
    { status: "down" as const, start: new Date(7_200_000), end: new Date(10_800_000) },
    { status: "maintenance" as const, start: new Date(10_800_000), end: new Date(14_400_000) },
    { status: "nodata" as const, start: new Date(14_400_000), end: new Date(18_000_000) },
  ];

  it("renders one tick per bucket with status-encoded heights and an aria summary", () => {
    const { container, getByRole } = render(
      <HeartbeatStrip buckets={buckets} ariaLabel="5 h" />,
    );
    expect(getByRole("img").getAttribute("aria-label")).toBe(
      "5 h: 1 up, 1 degraded, 1 down, 1 maintenance, 1 no data",
    );
    const ticks = [...container.querySelectorAll("[data-status] > span")] as HTMLElement[];
    expect(ticks.map((t) => t.style.height)).toEqual(["6px", "12px", "20px", "20px", "1px"]);
    expect(ticks[3]?.className).toContain("hatch");
  });

  it("renders the automatic axis", () => {
    const { getByText } = render(
      <HeartbeatStrip buckets={buckets} ariaLabel="5 h" axis="auto" />,
    );
    expect(getByText("now")).toBeDefined();
    expect(getByText("5 h ago")).toBeDefined();
  });

  it("makes buckets clickable when asked", () => {
    const onBucketClick = mock((_index: number) => {});
    const { getAllByRole } = render(
      <HeartbeatStrip buckets={buckets} ariaLabel="5 h" onBucketClick={onBucketClick} />,
    );
    const buttons = getAllByRole("button");
    expect(buttons).toHaveLength(5);
    fireEvent.click(buttons[2]!);
    expect(onBucketClick).toHaveBeenCalledWith(2);
  });
});

describe("SloScale / GraduatedScale", () => {
  it("draws the remaining bar at the right width in the status colour", () => {
    const { getByTestId, getByRole } = render(
      <SloScale remainingPercent={42} status="degraded" />,
    );
    const bar = getByTestId("graduated-scale-bar");
    expect(bar.style.width).toBe("42%");
    expect(bar.className).toContain("bg-status-degraded");
    expect(getByRole("meter").getAttribute("aria-label")).toBe(
      "Downtime left: 42%",
    );
  });

  it("draws a used-up budget as an outlined track with a visible stub, not an empty rule", () => {
    const { getByTestId, getByRole } = render(
      <SloScale remainingPercent={0} status="down" />,
    );
    expect(getByTestId("graduated-scale-bar").className).toContain("min-w-[3px]");
    expect(getByRole("meter").className).toContain("ring-status-down");
  });

  it("draws no bar without data", () => {
    const { queryByTestId, getByRole } = render(
      <SloScale remainingPercent={null} status="nodata" />,
    );
    expect(queryByTestId("graduated-scale-bar")).toBeNull();
    // No value -> not a meter (a meter requires aria-valuenow): a labelled image.
    const scale = getByRole("img", { name: "Downtime left: no data" });
    expect(scale.hasAttribute("aria-valuenow")).toBe(false);
  });

  it("draws three default ticks and clamps", () => {
    const { container, getByTestId } = render(
      <GraduatedScale percent={150} status="up" ariaLabel="x" />,
    );
    expect(getByTestId("graduated-scale-bar").style.width).toBe("100%");
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThanOrEqual(3);
  });
});

describe("SystemChip", () => {
  it("renders glyph, mono name and environment", () => {
    const { getByText, getByRole } = render(
      <SystemChip name="payments-api" status="down" environment="prod" />,
    );
    expect(getByText("payments-api").className).toContain("font-mono");
    expect(getByText("prod")).toBeDefined();
    expect(getByRole("img").getAttribute("aria-label")).toBe("payments-api: Down");
  });

  it("navigates client-side on a plain click", () => {
    const onNavigate = mock((_to: string) => {});
    const { getByRole } = render(
      <SystemChip name="db" href="/systems/db" onNavigate={onNavigate} />,
    );
    fireEvent.click(getByRole("link"));
    expect(onNavigate).toHaveBeenCalledWith("/systems/db");
  });
});

describe("KpiValue", () => {
  it("renders value and muted unit in mono", () => {
    const { getByText, container } = render(<KpiValue value="128" unit="ms" />);
    expect(getByText("ms").className).toContain("unit");
    expect(container.firstElementChild?.className).toContain("font-mono");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("colours the number only together with a glyph", () => {
    const { container } = render(<KpiValue value={3} status="down" />);
    expect(container.firstElementChild?.className).toContain("text-status-down-text");
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("CountPill", () => {
  it("renders a red outlined problem count", () => {
    const { getByText } = render(<CountPill problems={1} total={4} />);
    const pill = getByText("1/4");
    expect(pill.getAttribute("data-variant")).toBe("problem");
    expect(pill.className).toContain("border-status-down");
    expect(pill.getAttribute("aria-label")).toBe("1 of 4 with problems");
  });

  it("renders a muted total", () => {
    const { getByText } = render(<CountPill problems={0} total={4} />);
    expect(getByText("4").getAttribute("data-variant")).toBe("total");
  });

  it("renders nothing without counts", () => {
    const { container } = render(<CountPill />);
    expect(container.textContent).toBe("");
  });
});

describe("FreshnessIndicator", () => {
  it("says that a read failed, never Live, and offers to try again", () => {
    const onRetry = mock(() => {});
    const { getByRole, queryByText } = render(
      <FreshnessIndicator mode="failed" updatedAt={new Date()} onRetry={onRetry} />,
    );
    expect(getByRole("status").textContent).toContain("Some data could not be loaded");
    expect(queryByText(/Live/)).toBeNull();
    fireEvent.click(getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows live text with a static square (no pulse)", () => {
    const { container, getByText } = render(
      <FreshnessIndicator mode="live" updatedAt={new Date()} />,
    );
    expect(getByText(/^Live/)).toBeDefined();
    expect(container.innerHTML).not.toContain("animate-");
  });

  it("is a toggle button when onToggle is given", () => {
    const onToggle = mock(() => {});
    const { getByRole } = render(
      <FreshnessIndicator mode="paused" pausedAt={new Date()} onToggle={onToggle} />,
    );
    const button = getByRole("button");
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("KpiValue face", () => {
  it("sets a word value in sans and a number in mono", async () => {
    const { KpiValue } = await import("./KpiValue");
    const { render, cleanup } = await import("@testing-library/react");
    const word = render(<KpiValue size="card" value="Healthy" />);
    expect(word.container.firstElementChild?.className).toContain("font-sans");
    expect(word.container.firstElementChild?.className).not.toContain("font-mono");
    cleanup();
    const num = render(<KpiValue size="card" value="99.9%" />);
    expect(num.container.firstElementChild?.className).toContain("font-mono");
    cleanup();
  });
});
