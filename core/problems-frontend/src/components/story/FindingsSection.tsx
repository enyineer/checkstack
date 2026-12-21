import React from "react";
import { useText } from "@checkstack/frontend-api";
import { Disclosure, StatusPill } from "@checkstack/ui";
import type { DiffGroup, DiffItem, FindingState, StoryDiff } from "@checkstack/problems-common";
import {
  chipOverflow,
  factChangeAria,
  factValueText,
  findingStateLabel,
  groupSummary,
  healthyFoldLabel,
  splitHealthyItems,
} from "../../logic/problem-story.logic";

const CHIP_LIMIT = 4;

function stateStatus({
  state,
  closed,
}: {
  state: FindingState;
  closed: boolean;
}): "down" | "up" | "neutral" {
  // A closed problem is history: no red pill for something that is over.
  if (closed) return state === "recovered" ? "up" : "neutral";
  if (state === "failing" || state === "new") return "down";
  return state === "recovered" ? "up" : "neutral";
}

const ItemRow: React.FC<{ item: DiffItem; closed: boolean }> = ({ item, closed }) => {
  const t = useText();
  return (
    <li className="py-2 text-sm" data-testid="finding-item" data-state={item.state}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <StatusPill status={stateStatus({ state: item.state, closed })} size="sm">
          {findingStateLabel({ state: item.state, closed })}
        </StatusPill>
        <span className="min-w-0 max-w-full font-medium text-foreground [overflow-wrap:anywhere]">
          {t(item.label)}
        </span>
        {item.context && (
          <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
            {t(item.context)}
          </span>
        )}
      </div>
      {item.facts.length > 0 && (
        <dl className="mt-1 grid grid-cols-[minmax(0,max-content)_minmax(0,1fr)] gap-x-3 gap-y-0.5 pl-0.5 sm:pl-4">
          {item.facts.map((fact) => (
            <React.Fragment key={fact.field.key}>
              <dt className="text-muted-foreground">{t(fact.field)}</dt>
              <dd className="tabular-nums [overflow-wrap:anywhere]" aria-label={factChangeAria({ fact })}>
                {factValueText({ fact })}
                {fact.expected !== undefined && (
                  <span className="ml-2 text-xs text-muted-foreground">(expected {fact.expected})</span>
                )}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </li>
  );
};

const GroupCard: React.FC<{ group: DiffGroup; defaultOpen: boolean; closed: boolean }> = ({
  group,
  defaultOpen,
  closed,
}) => {
  const t = useText();
  const { attention, healthy } = splitHealthyItems({ items: group.items });
  const chips = attention.slice(0, CHIP_LIMIT);
  const overflow = chipOverflow({ total: attention.length, limit: CHIP_LIMIT });
  const [open, setOpen] = React.useState(defaultOpen);
  return (
    <li className="rounded-lg border border-border bg-card p-3" data-testid="finding-group">
      <Disclosure
        open={open}
        onOpenChange={setOpen}
        label={<span className="text-left">{t(group.symptom)}</span>}
        summary={groupSummary({ group, closed })}
      >
        <ul className="mt-2 divide-y divide-border" data-testid="finding-items">
          {attention.map((item) => (
            <ItemRow key={item.id} item={item} closed={closed} />
          ))}
        </ul>
        {healthy.length > 0 && (
          <Disclosure
            className="mt-2"
            label={healthyFoldLabel({ count: healthy.length })}
            data-testid="finding-healthy"
          >
            <ul className="mt-1 divide-y divide-border">
              {healthy.map((item) => (
                <ItemRow key={item.id} item={item} closed={closed} />
              ))}
            </ul>
          </Disclosure>
        )}
      </Disclosure>
      {/* The collapsed view: what is affected, at a glance. */}
      {!open && chips.length > 0 && (
        <ul
          className="mt-2 flex flex-wrap gap-1.5"
          aria-label="Affected"
          data-testid="finding-chips"
        >
          {chips.map((item) => (
            <li
              key={item.id}
              className="max-w-full truncate rounded border border-border bg-inset px-1.5 py-0.5 text-xs"
            >
              {t(item.label)}
            </li>
          ))}
          {overflow && <li className="px-1 py-0.5 text-xs text-muted-foreground">{overflow}</li>}
        </ul>
      )}
    </li>
  );
};

/**
 * The grouped findings of the story: one card per symptom, collapsed to item
 * chips; expanding lists the items with a state chip and the then-to-now delta.
 * Healthy items fold into "N items OK". A single group opens by default.
 */
export const FindingsSection: React.FC<{ diff: StoryDiff; closed?: boolean }> = ({
  diff,
  closed = false,
}) => (
  <section aria-labelledby="problem-findings-title" data-testid="problem-findings">
    <h2 id="problem-findings-title" className="mb-2 text-sm font-semibold text-foreground">
      What is affected
    </h2>
    <ul className="space-y-2">
      {diff.groups.map((group) => (
        <GroupCard
          key={group.id}
          group={group}
          defaultOpen={diff.groups.length === 1}
          closed={closed}
        />
      ))}
    </ul>
  </section>
);
