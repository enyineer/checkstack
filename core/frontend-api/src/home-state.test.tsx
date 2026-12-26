import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useEffect } from "react";
import { act, cleanup, render } from "@testing-library/react";
import {
  combineHomeAttention,
  useHomeAttention,
  useHomeLastVisit,
  useHomeLayout,
  useReportHomeAttention,
  useReportHomeLastVisit,
  useReportHomeLayout,
  type HomeAttentionState,
} from "./home-state";

afterEach(() => cleanup());

describe("combineHomeAttention", () => {
  const cases: Array<{
    name: string;
    states: HomeAttentionState[];
    expected: HomeAttentionState;
  }> = [
    {
      name: "nothing reported is not loaded and not red",
      states: [],
      expected: { red: false, loaded: false },
    },
    {
      name: "a loading reporter contributes nothing",
      states: [{ red: true, loaded: false }],
      expected: { red: false, loaded: false },
    },
    {
      name: "any red reporter makes Home red",
      states: [
        { red: false, loaded: true },
        { red: true, loaded: true },
      ],
      expected: { red: true, loaded: true },
    },
    {
      name: "a slow reporter never hides a red one",
      states: [
        { red: true, loaded: true },
        { red: false, loaded: false },
      ],
      expected: { red: true, loaded: true },
    },
    {
      name: "all clear when every loaded reporter is calm",
      states: [
        { red: false, loaded: true },
        { red: false, loaded: true },
      ],
      expected: { red: false, loaded: true },
    },
  ];
  for (const { name, states, expected } of cases) {
    it(name, () => {
      expect(combineHomeAttention({ states })).toEqual(expected);
    });
  }
});

const Reader = () => {
  const attention = useHomeAttention();
  return <p data-testid="read">{`${attention.red}/${attention.loaded}`}</p>;
};

const RED: HomeAttentionState = { red: true, loaded: true };
const CALM: HomeAttentionState = { red: false, loaded: true };
const Reporter = ({ state }: { state: HomeAttentionState }) => {
  const report = useReportHomeAttention();
  useEffect(() => {
    report(state);
  }, [report, state]);
  return <></>;
};

describe("useHomeAttention / useReportHomeAttention", () => {
  it("reads what a reporter reports and resets when it unmounts", () => {
    const view = render(
      <>
        <Reader />
        <Reporter state={RED} />
      </>,
    );
    expect(view.getByTestId("read").textContent).toBe("true/true");
    act(() => {
      view.rerender(<Reader />);
    });
    expect(view.getByTestId("read").textContent).toBe("false/false");
  });

  it("combines two reporters", () => {
    const view = render(
      <>
        <Reader />
        <Reporter state={CALM} />
        <Reporter state={RED} />
      </>,
    );
    expect(view.getByTestId("read").textContent).toBe("true/true");
  });
});

const VisitAndLayout = () => {
  const reportVisit = useReportHomeLastVisit();
  const reportLayout = useReportHomeLayout();
  useEffect(() => {
    reportVisit({ loaded: true, previousVisitAt: "2026-12-08T10:00:00.000Z" });
    reportLayout({
      loaded: true,
      hiddenSections: ["reliability"],
      setHiddenSections: undefined,
    });
  }, [reportVisit, reportLayout]);
  return <></>;
};
const VisitAndLayoutReader = () => {
  const visit = useHomeLastVisit();
  const layout = useHomeLayout();
  return (
    <p data-testid="read">{`${visit.previousVisitAt}|${layout.hiddenSections.join(",")}`}</p>
  );
};

describe("last visit and layout", () => {
  it("expose what the triage plugin reported", () => {
    const view = render(
      <>
        <VisitAndLayoutReader />
        <VisitAndLayout />
      </>,
    );
    expect(view.getByTestId("read").textContent).toBe(
      "2026-12-08T10:00:00.000Z|reliability",
    );
    view.rerender(<VisitAndLayoutReader />);
    expect(view.getByTestId("read").textContent).toBe("null|");
  });
});
