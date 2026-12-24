import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  accessApiRef,
  isNavAnchor,
  useApi,
  type ShellRightPanelContext,
} from "@checkstack/frontend-api";
import {
  resolveText,
  type ProcedureWithMeta,
} from "@checkstack/common";
import {
  TOUR_CHAPTER_PARAM,
  canonicalChapterId,
  chapterPromise,
  isViewOnly,
  pickWelcomeChapters,
  type TourChapterDef,
  type TourStepDef,
} from "@checkstack/tips-common";
import { Spinner } from "@checkstack/ui";
import { TourChapterListView } from "./TourChapterListView";
import { TourChapterShell } from "./TourChapterShell";
import { TourHighlight } from "./TourHighlight";
import { TourCollapsedRow } from "./TourCollapsedRow";
import { dockAfterShow, dockAfterStatus } from "./dock.logic";
import type { AnchorStatus } from "./highlight.logic";
import { TourStepView } from "./TourStepView";
import type { ChapterCardData, StepViewData } from "./view-types";
import { useTourActions } from "./useTourActions";
import { useTourContributions } from "./useTourContributions";
import { useTourModel, type TourModel } from "./useTourModel";
import { useVerdicts, visibleSteps } from "./verdict-store";
import { stepTarget, withTourPanel } from "./tour-links";
import { useChapterScroll } from "./useChapterScroll";

const useNoDone = (): boolean | undefined => undefined;

/** What a chapter needs of the shell's bottom dock (narrow screens). */
interface DockControl {
  presentation: ShellRightPanelContext["presentation"];
  collapsed: boolean;
  setCollapsed: (collapsed: boolean) => void;
}

function toCard({
  model,
  chapter,
  level,
}: {
  model: TourModel;
  chapter: TourChapterDef;
  level: ChapterCardData["level"];
}): ChapterCardData {
  const record = model.progress.get(chapter.id);
  return {
    id: chapter.id,
    title: resolveText(chapter.label),
    promise: chapterPromise({ chapter, level }),
    level,
    viewOnly: isViewOnly({ chapter, level }),
    state: model.completed.has(chapter.id)
      ? "done"
      : record
        ? record.state
        : "new",
  };
}

/** Runs the contract verdict of a step action, team grants included. */
function ActionVerdict({
  gate,
  children,
}: {
  gate: ProcedureWithMeta;
  children: (allowed: boolean) => React.ReactElement;
}): React.ReactElement {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useProcedureAccess(gate);
  return children(allowed && !loading);
}

function StepConnector({
  chapterId,
  step,
  index,
  active,
  anchorMissing,
  doneHook,
  onSelect,
  onShow,
  onDoneChange,
}: {
  chapterId: string;
  step: TourStepDef;
  index: number;
  active: boolean;
  anchorMissing: boolean;
  doneHook: (() => boolean | undefined) | undefined;
  onSelect: () => void;
  onShow: () => void;
  onDoneChange: (props: { stepId: string; done: boolean | undefined }) => void;
}): React.ReactElement {
  const navigate = useNavigate();
  const useDone = doneHook ?? useNoDone;
  const done = useDone();
  useEffect(() => {
    onDoneChange({ stepId: step.id, done });
  }, [onDoneChange, step.id, done]);

  const view = (actionAllowed: boolean): React.ReactElement => {
    const target = stepTarget({ step, actionAllowed });
    const data: StepViewData = {
      id: step.id,
      title: resolveText(step.title),
      text: resolveText(step.text),
      open: target && { label: target.label },
      hasAnchor: step.anchor !== undefined,
      anchorMissing:
        active && anchorMissing && step.anchor !== undefined
          ? isNavAnchor({ anchor: step.anchor })
            ? "menu"
            : "page"
          : undefined,
      done,
    };
    return (
      <TourStepView
        step={data}
        index={index}
        active={active}
        onSelect={onSelect}
        onShow={onShow}
        onOpen={() => {
          if (target) void navigate(withTourPanel({ href: target.href, chapterId }));
        }}
      />
    );
  };
  return step.action ? (
    <ActionVerdict gate={step.action.gate}>{view}</ActionVerdict>
  ) : (
    view(false)
  );
}

function ChapterView({
  model,
  chapter,
  level,
  stepDone,
  dock,
  onBack,
  onMarkDone,
}: {
  model: TourModel;
  chapter: TourChapterDef;
  level: ChapterCardData["level"];
  stepDone: Record<string, (() => boolean | undefined) | undefined>;
  dock: DockControl;
  onBack: () => void;
  onMarkDone: () => void;
}): React.ReactElement {
  const verdicts = useVerdicts();
  const steps = useMemo(
    () => visibleSteps({ chapter, level, verdicts }),
    [chapter, level, verdicts],
  );
  // The step the person picked; until then the first one that is not done.
  const [pickedId, setPickedId] = useState<string | undefined>();
  // "Show me where" presses (0: none) and whether the last one found nothing.
  const [showNonce, setShowNonce] = useState(0);
  const [missingNonce, setMissingNonce] = useState<number | undefined>();
  const [doneMap, setDoneMap] = useState<Record<string, boolean | undefined>>(
    {},
  );
  const onDoneChange = useCallback(
    ({ stepId, done }: { stepId: string; done: boolean | undefined }) =>
      setDoneMap((previous) =>
        previous[stepId] === done ? previous : { ...previous, [stepId]: done },
      ),
    [],
  );

  const detected = steps.filter((step) => doneMap[step.id] !== undefined);
  const detectedDone = detected.filter((step) => doneMap[step.id] === true);
  const allDone = detected.length === steps.length && detectedDone.length === steps.length;
  const markedRef = useRef(false);
  useEffect(() => {
    if (allDone && !markedRef.current) {
      markedRef.current = true;
      onMarkDone();
    }
  }, [allDone, onMarkDone]);

  const activeStep =
    steps.find((step) => step.id === pickedId) ??
    steps.find((step) => doneMap[step.id] !== true) ??
    steps[0];
  const activeIndex = activeStep ? steps.indexOf(activeStep) : -1;
  const { collapsed, setCollapsed } = dock;

  const onShow = useCallback(
    (stepId: string) => {
      setPickedId(stepId);
      setMissingNonce(undefined);
      setShowNonce((previous) => previous + 1);
      // The page (and the sidebar entry) must be visible, not the tour.
      setCollapsed(dockAfterShow({ presentation: dock.presentation }));
    },
    [setCollapsed, dock.presentation],
  );
  const onStatus = useCallback(
    ({ status, nonce }: { status: AnchorStatus; nonce: number }) => {
      if (status === "missing") setMissingNonce(nonce);
      const next = dockAfterStatus({ presentation: dock.presentation, status });
      if (next !== undefined) setCollapsed(next);
    },
    [setCollapsed, dock.presentation],
  );
  return (
    <>
      {/* Hidden, not unmounted, while collapsed: the active step, the done
          marks and the highlight survive the dock folding away. */}
      <div hidden={collapsed}>
        <TourChapterShell
          chapter={toCard({ model, chapter, level })}
          doneCount={detected.length > 0 ? detectedDone.length : undefined}
          total={steps.length}
          onBack={onBack}
          onMarkDone={onMarkDone}
        >
          {steps.map((step, index) => (
            <StepConnector
              key={`${level}:${step.id}`}
              chapterId={chapter.id}
              step={step}
              index={index}
              active={step.id === activeStep?.id}
              anchorMissing={
                missingNonce !== undefined && missingNonce === showNonce
              }
              doneHook={stepDone[`${chapter.id}/${step.id}`]}
              onSelect={() => setPickedId(step.id)}
              onShow={() => onShow(step.id)}
              onDoneChange={onDoneChange}
            />
          ))}
        </TourChapterShell>
      </div>
      {collapsed && (
        <TourCollapsedRow
          title={activeStep ? resolveText(activeStep.title) : "Tour"}
          position={
            activeIndex >= 0
              ? { index: activeIndex, total: steps.length }
              : undefined
          }
          onExpand={() => setCollapsed(false)}
        />
      )}
      <TourHighlight
        anchor={activeStep?.anchor}
        showNonce={showNonce}
        onStatus={onStatus}
      />
    </>
  );
}

/**
 * The tour right-hand panel (ShellRightPanelSlot, `?panel=tour`): a chapter
 * list, or one chapter's steps. A side panel, not an overlay, so it stays open
 * while the person clicks around. Esc closes it and focus returns to whatever
 * opened it.
 */
export function TourPanel({
  onClose,
  presentation,
  collapsed,
  setCollapsed,
}: ShellRightPanelContext): React.ReactElement {
  const dock = useMemo<DockControl>(
    () => ({ presentation, collapsed, setCollapsed }),
    [presentation, collapsed, setCollapsed],
  );
  const model = useTourModel();
  const actions = useTourActions({ model });
  const { stepDone } = useTourContributions();
  const [params, setParams] = useSearchParams();
  const rawChapterId = params.get(TOUR_CHAPTER_PARAM);
  // An old link (a renamed chapter) opens the chapter under its new id.
  const chapterId = rawChapterId
    ? canonicalChapterId({ chapterId: rawChapterId })
    : undefined;
  const rootRef = useRef<HTMLDivElement>(null);

  // Focus: into the panel on open, back to the opener on close. Before
  // `useChapterScroll`, which then moves it to the chapter's heading.
  useLayoutEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // The page behind must not move: on a phone the panel stands after it.
    rootRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener && opener !== document.body && opener.isConnected) {
        opener.focus();
      }
    };
  }, []);

  const entry = chapterId
    ? model.usable.find((candidate) => candidate.chapter.id === chapterId)
    : undefined;
  const { leaveList } = useChapterScroll({
    rootRef,
    chapterId: entry?.chapter.id,
  });

  // A chapter opened from a link (assistant, notification) counts as seen.
  const seenRef = useRef<string | undefined>(undefined);
  const { open } = actions;
  useEffect(() => {
    if (!entry || seenRef.current === entry.chapter.id) return;
    seenRef.current = entry.chapter.id;
    const state = model.progress.get(entry.chapter.id)?.state;
    if (state === undefined || state === "offered") {
      open({ chapterId: entry.chapter.id });
    }
  }, [entry, model.progress, open]);

  const back = useCallback(() => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(TOUR_CHAPTER_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [setParams]);

  // Up to six chapters picked for this person, the rest behind one fold.
  const [allOpen, setAllOpen] = useState(false);
  const { suggested, more } = useMemo(() => {
    const todo = model.usable.filter(({ chapter }) => !model.completed.has(chapter.id));
    const picked = new Set(
      pickWelcomeChapters({ usable: todo.length > 0 ? todo : model.usable }).map(
        ({ chapter }) => chapter.id,
      ),
    );
    const cards = model.usable.map(({ chapter, level }) => toCard({ model, chapter, level }));
    return {
      suggested: cards.filter((card) => picked.has(card.id)),
      more: cards.filter((card) => !picked.has(card.id)),
    };
  }, [model]);

  const { done } = actions;
  const markDone = useCallback(() => {
    if (chapterId) done({ chapterId });
  }, [done, chapterId]);

  let body: React.ReactElement;
  if (!model.ready) {
    body = (
      <div className="p-4">
        <Spinner label="Loading the tour..." />
      </div>
    );
  } else if (chapterId && entry) {
    body = (
      <ChapterView
        key={`${entry.chapter.id}:${entry.level}`}
        model={model}
        chapter={entry.chapter}
        level={entry.level}
        stepDone={stepDone}
        dock={dock}
        onBack={back}
        onMarkDone={markDone}
      />
    );
  } else if (collapsed) {
    body = (
      <TourCollapsedRow
        title="Pick a chapter"
        position={undefined}
        onExpand={() => setCollapsed(false)}
      />
    );
  } else {
    body = (
      <>
        {chapterId && (
          <p className="px-4 pt-3 text-sm text-muted-foreground">
            You have no access to that chapter.
          </p>
        )}
        <TourChapterListView
          chapters={suggested}
          more={more}
          moreOpen={allOpen}
          onMoreOpenChange={setAllOpen}
          onOpen={({ chapterId: id }) => {
            leaveList({ chapterId: id });
            open({ chapterId: id });
          }}
          heading="What you can do"
        />
      </>
    );
  }

  return (
    <div
      ref={rootRef}
      tabIndex={-1}
      className="outline-none"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {body}
    </div>
  );
}
