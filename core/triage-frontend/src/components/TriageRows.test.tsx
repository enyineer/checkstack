import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { cleanup, fireEvent, within } from "@testing-library/react";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import type { GetIssuesOutput, TriageGroup } from "@checkstack/triage-common";
import {
  FIXTURE_NOW,
  makeGroup,
  makeIssue,
  makeIssuesOutput,
} from "../testing/fixtures";
import { useExpandedRows } from "../hooks/useExpandedRows";
import { buildAttentionRows } from "../logic/attention-rows.logic";
import { TriageQueue } from "./TriageQueue";

/**
 * Guards of Home's rows in BOTH layouts (desktop table, phone cards):
 *  - a row's primary action renders exactly ONCE, collapsed and expanded
 *    (the details bar used to repeat "Open system" on a phone);
 *  - an expanded row closes on one chevron click and one body click, and a
 *    user's toggle beats the auto-expand rule across refetches and remounts.
 */

const MOBILE_QUERY = "(max-width: 767px)";
const realMatchMedia = globalThis.matchMedia;

const setLayout = ({ mobile }: { mobile: boolean }) => {
  globalThis.matchMedia = ((query: string) => ({
    matches: mobile && query === MOBILE_QUERY,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
};

beforeEach(() => hostPluginRegistry.reset());
afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
  globalThis.matchMedia = realMatchMedia;
});

const LAYOUTS = [
  { name: "phone cards", mobile: true },
  { name: "desktop table", mobile: false },
] as const;

/** Every kind of primary target `primaryTarget` can pick. */
const GROUP_VARIANTS: readonly { name: string; group: TriageGroup }[] = [
  { name: "system fallback", group: makeGroup() },
  {
    name: "incident primary action",
    group: makeGroup({
      issues: [
        makeIssue({
          kind: "incident",
          title: "Checkout down",
          primaryActionLabel: "Open incident",
          href: "/incident/i1",
        }),
      ],
    }),
  },
  {
    name: "open problem",
    group: makeGroup({
      issues: [makeIssue({ title: "Latency", problemHref: "/problems/p1" })],
    }),
  },
  {
    name: "no system page (incident only)",
    group: makeGroup({
      systemHref: null,
      issues: [
        makeIssue({
          kind: "incident",
          primaryActionLabel: "Open incident",
          href: "/incident/i1",
        }),
      ],
    }),
  },
];

/**
 * Home's wiring: the page owns the expansion state and may swap the queue for
 * another frame (`showQueue`), or replace the data with an equal new object.
 */
const Harness = ({ initial }: { initial: GetIssuesOutput }) => {
  const [data, setData] = useState(initial);
  const [showQueue, setShowQueue] = useState(true);
  const expansion = useExpandedRows({ rowCount: data.groups.length });
  return (
    <>
      <button
        type="button"
        onClick={() => setData((previous) => structuredClone(previous))}
      >
        refetch
      </button>
      <button type="button" onClick={() => setShowQueue((shown) => !shown)}>
        swap
      </button>
      <button
        type="button"
        onClick={() =>
          setData((previous) => ({
            ...previous,
            groups: [
              ...previous.groups,
              makeGroup({ systemId: "z", systemName: "zeta" }),
            ],
          }))
        }
      >
        grow
      </button>
      <button
        type="button"
        onClick={() =>
          setData((previous) => ({
            ...previous,
            groups: previous.groups.slice(0, -1),
          }))
        }
      >
        shrink
      </button>
      {showQueue && (
        <TriageQueue
          data={data}
          rows={buildAttentionRows({ data })}
          toneFilter={null}
          onClearFilter={() => {}}
          grantedRules={[]}
          now={FIXTURE_NOW}
          expansion={expansion}
        />
      )}
    </>
  );
};

const render = ({
  groups,
  mobile,
}: {
  groups: TriageGroup[];
  mobile: boolean;
}) => {
  setLayout({ mobile });
  return renderPlugin({
    ui: <Harness initial={makeIssuesOutput({ groups })} />,
  });
};

type View = Awaited<ReturnType<typeof render>>;

/** A row and its details container (a sibling `tr` on desktop, a child on a phone). */
const rowScope = (view: View, systemId: string): HTMLElement[] => [
  ...view.container.querySelectorAll<HTMLElement>(
    `[data-system-id="${systemId}"], [data-details-for="${systemId}"]`,
  ),
];

/** "label -> href" of every visible link and its count within the row scope. */
const linkCounts = (view: View, systemId: string): Map<string, number> => {
  const counts = new Map<string, number>();
  const scopes = rowScope(view, systemId);
  for (const scope of scopes) {
    // The details container of a phone card is INSIDE the row: count it once.
    if (scope.hasAttribute("data-details-for") && scopes[0]?.contains(scope))
      continue;
    for (const link of scope.querySelectorAll("a")) {
      const key = `${link.textContent?.trim()} -> ${link.getAttribute("href")}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
};

const chevron = (view: View, name: string) =>
  view.getByRole("button", { name: new RegExp(`details of ${name}`) });

describe("a row's primary action appears exactly once", () => {
  for (const layout of LAYOUTS) {
    for (const variant of GROUP_VARIANTS) {
      for (const state of ["collapsed", "expanded"] as const) {
        it(`${layout.name}, ${variant.name}, ${state}`, async () => {
          // Three rows start collapsed; one row auto-expands.
          const groups =
            state === "expanded"
              ? [variant.group]
              : [
                  variant.group,
                  makeGroup({ systemId: "x", systemName: "x-api" }),
                  makeGroup({ systemId: "y", systemName: "y-api" }),
                ];
          const view = await render({ groups, mobile: layout.mobile });
          const id = variant.group.systemId;
          expect(
            chevron(view, variant.group.systemName).getAttribute(
              "aria-expanded",
            ),
          ).toBe(String(state === "expanded"));
          // The bug class: NO action (label + href) shows twice in one row.
          for (const [key, count] of linkCounts(view, id)) {
            expect({ key, count }).toEqual({ key, count: 1 });
          }
          // The row header owns the primary action; the details never carry one.
          const primary = view.container.querySelector(
            `[data-system-id="${id}"] [data-primary-target]`,
          );
          const details = view.container.querySelector(
            `[data-details-for="${id}"]`,
          );
          expect(primary).not.toBeNull();
          if (details) {
            expect(details.querySelector("[data-primary-target]")).toBeNull();
            const label = primary?.textContent?.trim() ?? "";
            expect(
              within(details as HTMLElement).queryAllByRole("link", {
                name: label,
              }),
            ).toHaveLength(0);
          }
        });
      }
    }
  }
});

describe("closing an expanded row", () => {
  for (const layout of LAYOUTS) {
    describe(layout.name, () => {
      const one = () => [makeGroup()];

      it("closes an auto-expanded row on ONE chevron click, and reopens on one", async () => {
        const view = await render({ groups: one(), mobile: layout.mobile });
        const button = chevron(view, "checkout-api");
        expect(button.getAttribute("aria-expanded")).toBe("true");
        fireEvent.click(button);
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
        fireEvent.click(chevron(view, "checkout-api"));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("true");
      });

      it("closes an auto-expanded row on ONE click on its body", async () => {
        const view = await render({ groups: one(), mobile: layout.mobile });
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("true");
        // The owner text sits in the row header only (the details never repeat it).
        fireEvent.click(view.getByText("Payments"));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
        fireEvent.click(view.getByText("Payments"));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("true");
      });

      it("stays closed when the groups are replaced with an equal new array (refetch)", async () => {
        const view = await render({ groups: one(), mobile: layout.mobile });
        fireEvent.click(chevron(view, "checkout-api"));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
        for (let refetch = 0; refetch < 3; refetch += 1) {
          fireEvent.click(view.getByRole("button", { name: "refetch" }));
          expect(
            chevron(view, "checkout-api").getAttribute("aria-expanded"),
          ).toBe("false");
        }
      });

      it("stays closed when the queue is swapped out for another frame and back", async () => {
        const view = await render({ groups: one(), mobile: layout.mobile });
        fireEvent.click(chevron(view, "checkout-api"));
        fireEvent.click(view.getByRole("button", { name: "swap" }));
        expect(
          view.queryByRole("button", { name: /details of checkout-api/ }),
        ).toBeNull();
        fireEvent.click(view.getByRole("button", { name: "swap" }));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
      });

      it("freezes an untouched row's default when the row count crosses the threshold, and lets a toggle beat it", async () => {
        // Two rows: both auto-expanded. Close "checkout-api"; leave "billing".
        const view = await render({
          groups: [
            makeGroup(),
            makeGroup({ systemId: "b", systemName: "billing" }),
          ],
          mobile: layout.mobile,
        });
        fireEvent.click(chevron(view, "checkout-api"));
        // Grow to three rows: "billing" was never touched and keeps the default
        // it had when first seen (expanded); the NEW row starts collapsed.
        fireEvent.click(view.getByRole("button", { name: "grow" }));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
        expect(chevron(view, "billing").getAttribute("aria-expanded")).toBe(
          "true",
        );
        expect(chevron(view, "zeta").getAttribute("aria-expanded")).toBe(
          "false",
        );
        // Close billing explicitly, shrink back: the choices stand.
        fireEvent.click(chevron(view, "billing"));
        fireEvent.click(view.getByRole("button", { name: "shrink" }));
        expect(
          chevron(view, "checkout-api").getAttribute("aria-expanded"),
        ).toBe("false");
        expect(chevron(view, "billing").getAttribute("aria-expanded")).toBe(
          "false",
        );
      });
    });
  }
});
