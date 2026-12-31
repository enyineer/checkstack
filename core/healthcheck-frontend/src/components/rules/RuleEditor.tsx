import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button, Panel, usePerformance } from "@checkstack/ui";
import { keptStoredRules, type AssertableFieldDto } from "@checkstack/common";
import { Plus, Sparkles } from "lucide-react";
import { GroupBlock } from "./GroupBlock";
import { RuleRow, type RowFrame } from "./RuleRow";
import { suggestJsonPaths, type PathSuggestion } from "./path-suggestions.logic";
import { seedRule, takesJsonPath } from "./rule-fields.logic";
import {
  blurKey,
  collectRuleIssues,
  draftIdOf,
  duplicateRuleKeys,
  indexIssues,
  isIssueVisible,
  type RuleControl,
} from "./rule-issues.logic";
import { evaluateDraft } from "./rule-verdict.logic";
import {
  appendGroup,
  appendMember,
  appendRule,
  canAddItem,
  canAddMember,
  duplicateAt,
  ensureIds,
  groupTargets as listGroupTargets,
  isGroupInput,
  locationKey,
  moveIntoGroup,
  moveOutOfGroup,
  moveStep,
  removeAt,
  replaceRule,
  ruleAt,
  uniqueId,
  updateGroup,
  type AnyRuleInput,
  type AssertionItemInput,
  type RuleLocation,
} from "./rule-tree.logic";

export interface RuleEditorSample {
  /** The collector entry's result values from the last test (`ResultEnvelope` value section for this entry). */
  values: Record<string, unknown>;
  /** True when What-to-check config or the Test-as context changed since that test. */
  stale: boolean;
}

export interface RuleEditorProps {
  assertable: ReadonlyArray<AssertableFieldDto>;
  /** The entry's assertion set (rules + groups), input shape. */
  value: AssertionItemInput[];
  onChange: (next: AssertionItemInput[]) => void;
  /**
   * The rules as the server returned them. While `value` is unchanged, a stored
   * rule the server could not return in full does not block Save.
   */
  saved?: AssertionItemInput[];
  /** false on a fresh form; true after the first Save or Test attempt (then validation is live). */
  showAllIssues: boolean;
  /**
   * Number of Save / Test attempts so far. A rule or group added after the
   * latest attempt stays neutral (fresh-form timing) until its controls are
   * left or the next attempt bumps this count.
   */
  attemptCount?: number;
  /** Every issue, shown or not: false blocks Save. */
  onValidChange?: (valid: boolean) => void;
  /**
   * Whether no issue is SHOWN right now. Drive issue counts and the "Fix
   * before saving" list from this, so a just-added empty rule is not counted
   * before the user had a chance to fill it in.
   */
  onShownValidChange?: (valid: boolean) => void;
  sample?: RuleEditorSample;
  readOnly?: boolean;
  /** Scroll to and briefly highlight this rule (just added by a pick). */
  highlightRuleId?: string;
  /** Collector default rules (`collector.result.defaults`) for "Use defaults" in the empty state. */
  defaults?: AssertionItemInput[];
  idPrefix: string;
  /**
   * Rules only: no "Add group" and no group controls, for a list that stores
   * a flat array of rules (the assertions of one HTTP flow step).
   */
  flat?: boolean;
}

export type { AssertionItemInput } from "./rule-tree.logic";

const HIGHLIGHT_MS = 2000;
const EMPTY_ISSUES: ReadonlyMap<RuleControl, string> = new Map();
const EMPTY_IDS: ReadonlySet<string> = new Set();

/** Id of the rule / group at a location (a fallback for legacy items without one). */
function rowIdOf({ items, location }: { items: ReadonlyArray<AssertionItemInput>; location: RuleLocation }): string {
  const item = items[location.index];
  const target = location.member === undefined ? item : item && isGroupInput(item) ? item.rules[location.member] : undefined;
  return target?.id ?? draftIdOf({ location });
}

/**
 * The visual rule editor of one check item: "All of these must hold", a
 * list of rules and groups (All of / Any of / None of, one nesting level),
 * fully editable (add, group, move, reorder with Alt+Up/Down, duplicate,
 * delete with Undo), validated by the same `validateAssertionSet` the server
 * runs, and evaluated live against the last test's sample.
 */
export function RuleEditor({
  assertable,
  value,
  onChange,
  saved,
  showAllIssues,
  attemptCount = 0,
  onValidChange,
  onShownValidChange,
  sample,
  readOnly = false,
  highlightRuleId,
  defaults,
  idPrefix,
  flat = false,
}: RuleEditorProps): React.ReactElement {
  const { isLowPower } = usePerformance();
  const [blurred, setBlurred] = useState<ReadonlySet<string>>(() => new Set());
  const [moreOpen, setMoreOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [undo, setUndo] = useState<{ snapshot: AssertionItemInput[]; message: string } | undefined>();
  const [flashId, setFlashId] = useState<string | undefined>();
  /** Rows added since the latest Save / Test attempt (neutral until visited or the next attempt). */
  const [fresh, setFresh] = useState<{ attempt: number; ids: ReadonlySet<string> }>(() => ({
    attempt: attemptCount,
    ids: new Set(),
  }));
  // A new attempt reveals every fresh row (derived during render, no effect).
  const freshIds = fresh.attempt === attemptCount ? fresh.ids : EMPTY_IDS;
  const markFresh = (ids: ReadonlyArray<string>) =>
    setFresh((current) => ({
      attempt: attemptCount,
      ids: new Set([...(current.attempt === attemptCount ? current.ids : []), ...ids]),
    }));
  const controls = useRef(new Map<string, HTMLElement>());
  const pendingFocus = useRef<string[] | undefined>(undefined);

  const registerControl = useCallback((key: string, element: HTMLElement | null) => {
    if (element) controls.current.set(key, element);
    else controls.current.delete(key);
  }, []);

  // Move focus after a structural edit, once the new rows are mounted.
  useLayoutEffect(() => {
    const keys = pendingFocus.current;
    if (!keys) return;
    pendingFocus.current = undefined;
    for (const key of keys) {
      const element = controls.current.get(key);
      if (element && !(element instanceof HTMLButtonElement && element.disabled)) {
        element.focus();
        return;
      }
    }
  });

  // Scroll to and briefly highlight a rule added from the test result.
  useEffect(() => {
    if (!highlightRuleId) return;
    const element = controls.current.get(`${highlightRuleId}:row`);
    element?.scrollIntoView?.({ block: "nearest", behavior: isLowPower ? "auto" : "smooth" });
    setFlashId(highlightRuleId);
    const timer = setTimeout(() => setFlashId(undefined), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [highlightRuleId, isLowPower]);

  const issues = useMemo(
    () =>
      saved && keptStoredRules({ incoming: value, stored: saved })
        ? []
        : collectRuleIssues({ items: value, assertable }),
    [value, saved, assertable],
  );
  const valid = issues.length === 0;
  useEffect(() => {
    onValidChange?.(valid);
  }, [valid, onValidChange]);

  const shownIssues = useMemo(
    () =>
      issues.filter((issue) => {
        const rowId = rowIdOf({ items: value, location: issue.location });
        // A member of a fresh group is fresh too.
        const groupId = issue.location.member === undefined ? undefined : rowIdOf({ items: value, location: { index: issue.location.index } });
        return isIssueVisible({
          issue,
          rule: ruleAt({ items: value, location: issue.location }),
          showAllIssues,
          blurred,
          fresh: freshIds.has(rowId) || (groupId !== undefined && freshIds.has(groupId)),
        });
      }),
    [issues, value, showAllIssues, blurred, freshIds],
  );
  const visibleIssues = useMemo(() => indexIssues(shownIssues), [shownIssues]);
  const shownValid = shownIssues.length === 0;
  useEffect(() => {
    onShownValidChange?.(shownValid);
  }, [shownValid, onShownValidChange]);

  const verdicts = useMemo(
    () => (sample ? evaluateDraft({ items: value, assertable, values: sample.values }) : undefined),
    [sample, value, assertable],
  );

  const pathSuggestions = useMemo(() => {
    const byField = new Map<string, PathSuggestion[]>();
    if (!sample) return byField;
    for (const field of assertable) {
      if (takesJsonPath(field)) byField.set(field.field, suggestJsonPaths({ value: sample.values[field.field] }));
    }
    return byField;
  }, [sample, assertable]);

  const targets = useMemo(() => listGroupTargets({ items: value }), [value]);
  const duplicates = useMemo(() => duplicateRuleKeys(value), [value]);

  /** Apply an edit; a structural one may move focus and offer Undo. */
  const commit = useCallback(
    (next: AssertionItemInput[], options: { focus?: string[]; undoMessage?: string; previous?: AssertionItemInput[] } = {}) => {
      pendingFocus.current = options.focus;
      setUndo(options.undoMessage && options.previous ? { snapshot: options.previous, message: options.undoMessage } : undefined);
      onChange(next);
    },
    [onChange],
  );

  const freshRule = (items: ReadonlyArray<AssertionItemInput>): AnyRuleInput | undefined =>
    seedRule({ assertable, id: uniqueId({ items, prefix: "rule" }) });

  const addRule = () => {
    const items = ensureIds(value);
    const rule = freshRule(items);
    if (!rule?.id) return;
    markFresh([rule.id]);
    commit(appendRule({ items, rule }), { focus: [`${rule.id}:field`] });
  };

  const addGroup = () => {
    const items = ensureIds(value);
    const rule = freshRule(items);
    if (!rule) return;
    const next = appendGroup({ items, rule });
    const groupId = rowIdOf({ items: next, location: { index: next.length - 1 } });
    markFresh([groupId, ...(rule.id ? [rule.id] : [])]);
    commit(next, { focus: [`${groupId}:mode`] });
  };

  const addMember = (index: number) => {
    const items = ensureIds(value);
    const rule = freshRule(items);
    if (!rule?.id) return;
    markFresh([rule.id]);
    commit(appendMember({ items, index, rule }), { focus: [`${rule.id}:field`] });
  };

  const applyDefaults = () => {
    if (!defaults) return;
    commit(ensureIds(defaults), {});
  };

  const structural = (location: RuleLocation, op: (items: AssertionItemInput[], location: RuleLocation) => { items: AssertionItemInput[]; location: RuleLocation }, focusControl?: string) => {
    const items = ensureIds(value);
    const id = rowIdOf({ items, location });
    const result = op(items, location);
    const newId = rowIdOf({ items: result.items, location: result.location });
    commit(result.items, {
      focus: [...(focusControl ? [`${newId}:${focusControl}`] : []), `${newId}:row`, `${id}:row`],
    });
  };

  const remove = (location: RuleLocation, noun: "Rule" | "Group") => {
    const items = ensureIds(value);
    commit(removeAt({ items, location }), {
      focus: ["undo"],
      undoMessage: `${noun} deleted.`,
      previous: items,
    });
  };

  const restore = () => {
    if (!undo) return;
    const snapshot = undo.snapshot;
    setUndo(undefined);
    pendingFocus.current = [];
    onChange(snapshot);
  };

  const toggleMore = (id: string) =>
    setMoreOpen((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const onBlurControl = (ruleId: string, control: RuleControl) =>
    setBlurred((current) => {
      const key = blurKey({ ruleId, control });
      if (current.has(key)) return current;
      return new Set([...current, key]);
    });

  const stale = sample?.stale ?? false;
  const canAdd = canAddItem(value) && assertable.length > 0;

  const frameFor = ({
    location,
    siblings,
  }: {
    location: RuleLocation;
    siblings: number;
  }): RowFrame => {
    const rowId = rowIdOf({ items: value, location });
    const position = location.member ?? location.index;
    const isMember = location.member !== undefined;
    return {
      domId: `${idPrefix}-${rowId}`,
      rowId,
      readOnly,
      registerControl,
      // A member at the edge may still move: it leaves the group.
      canMoveUp: isMember || position > 0,
      canMoveDown: isMember || position < siblings - 1,
      onMove: (direction) =>
        structural(location, (items, at) => moveStep({ items, location: at, direction }), direction === "up" ? "moveUp" : "moveDown"),
      onDuplicate: () => structural(location, (items, at) => duplicateAt({ items, location: at }), isMember ? "field" : undefined),
      onDelete: () => remove(location, isMember || !isGroupInput(value[location.index]!) ? "Rule" : "Group"),
      moreOpen: moreOpen.has(rowId),
      onToggleMore: () => toggleMore(rowId),
      highlighted: flashId === rowId,
    };
  };

  const renderRule = (rule: AnyRuleInput, location: RuleLocation, siblings: number) => {
    const frame = frameFor({ location, siblings });
    const key = locationKey(location);
    return (
      <li key={frame.rowId}>
        <RuleRow
          rule={rule}
          isMember={location.member !== undefined}
          assertable={assertable}
          frame={frame}
          onChange={(next) => commit(replaceRule({ items: value, location, rule: next }))}
          onBlurControl={(control) => onBlurControl(frame.rowId, control)}
          issues={visibleIssues.get(key) ?? EMPTY_ISSUES}
          verdict={rule.unreadable ? undefined : verdicts?.items.get(key)}
          stale={stale}
          pathSuggestions={pathSuggestions.get(rule.field.replace(/\.\$$/, "")) ?? []}
          canDuplicate={location.member === undefined ? canAddItem(value) : canAddMember({ items: value, index: location.index })}
          groupTargets={targets}
          onMoveIntoGroup={(groupIndex) =>
            structural(location, (items, at) => moveIntoGroup({ items, index: at.index, groupIndex }))
          }
          onMoveOutOfGroup={() => structural(location, (items, at) => moveOutOfGroup({ items, location: at }), "more")}
          duplicate={duplicates.has(key)}
        />
      </li>
    );
  };

  const undoBar = undo && !readOnly && (
    <Panel role="status" padding="none" className="flex items-center gap-2 px-3 py-2 text-sm">
      <span>{undo.message}</span>
      <Button
        ref={(element) => registerControl("undo", element)}
        type="button"
        variant="ghost"
        size="sm"
        className="h-7"
        onClick={restore}
      >
        Undo
      </Button>
    </Panel>
  );

  if (value.length === 0) {
    return (
      <div className="space-y-2" data-rule-editor={idPrefix}>
        <Panel padding="lg" className="border-dashed text-sm">
          <p className="text-muted-foreground">No rules: a run passes as long as the check completes.</p>
          {!readOnly && (
            <div className="mt-3 flex flex-wrap gap-2">
              {defaults && defaults.length > 0 && (
                <Button type="button" variant="secondary" size="sm" onClick={applyDefaults}>
                  <Sparkles className="mr-1.5 h-3.5 w-3.5" />
                  Use the recommended rules
                </Button>
              )}
              {assertable.length > 0 ? (
                <Button type="button" variant="ghost" size="sm" onClick={addRule}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  Add rule
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground">This check item does not report any fields to check.</p>
              )}
            </div>
          )}
        </Panel>
        {undoBar}
      </div>
    );
  }

  return (
    <div className="space-y-2" data-rule-editor={idPrefix}>
      <p id={`${idPrefix}-heading`} className="text-xs font-medium text-muted-foreground">
        All of these must hold
      </p>
      <ol
        aria-labelledby={`${idPrefix}-heading`}
        className="divide-y divide-border overflow-hidden rounded-md border border-border bg-card"
      >
        {value.map((item, index) => {
          if (!isGroupInput(item)) return renderRule(item, { index }, value.length);
          const frame = frameFor({ location: { index }, siblings: value.length });
          return (
            <li key={frame.rowId}>
              <GroupBlock
                group={item}
                frame={frame}
                onChange={(patch) => commit(updateGroup({ items: value, index, patch }))}
                onAddMember={() => addMember(index)}
                canAddMember={canAddMember({ items: value, index })}
                canDuplicate={canAddItem(value)}
                verdict={verdicts?.items.get(locationKey({ index }))}
                stale={stale}
              >
                {item.rules.map((rule, member) => renderRule(rule, { index, member }, item.rules.length))}
              </GroupBlock>
            </li>
          );
        })}
      </ol>
      {undoBar}
      {!readOnly && (
        <div className="flex flex-wrap gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={addRule} disabled={!canAdd}>
            <Plus className="mr-1.5 h-3.5 w-3.5" />
            Add rule
          </Button>
          {!flat && (
            <Button type="button" variant="ghost" size="sm" onClick={addGroup} disabled={!canAdd}>
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add group
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
