import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  accessApiRef,
  useApi,
  type ShellRightPanelContext,
} from "@checkstack/frontend-api";
import {
  resolveRoute,
  resolveText,
  type ProcedureWithMeta,
} from "@checkstack/common";
import {
  TOUR_CHAPTER_PARAM,
  canonicalChapterId,
  chapterPromise,
  isViewOnly,
  type TourChapterDef,
  type TourStepDef,
} from "@checkstack/tips-common";
import { TourChapterListView } from "./TourChapterListView";
import { TourChapterShell } from "./TourChapterShell";
import { TourHighlight } from "./TourHighlight";
import { TourStepView } from "./TourStepView";
import type { ChapterCardData, StepViewData } from "./view-types";
import { useTourActions } from "./useTourActions";
import { useTourContributions } from "./useTourContributions";
import { useTourModel, type TourModel } from "./useTourModel";
import { useVerdicts, visibleSteps } from "./verdict-store";
import { hasDistinctOpenTarget, withTourPanel } from "./tour-links";

const useNoDone = (): boolean | undefined => undefined;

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
    title: resolveText(chapter.title),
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
  doneHook,
  onSelect,
  onDoneChange,
}: {
  chapterId: string;
  step: TourStepDef;
  index: number;
  active: boolean;
  doneHook: (() => boolean | undefined) | undefined;
  onSelect: () => void;
  onDoneChange: (props: { stepId: string; done: boolean | undefined }) => void;
}): React.ReactElement {
  const navigate = useNavigate();
  const useDone = doneHook ?? useNoDone;
  const done = useDone();
  useEffect(() => {
    onDoneChange({ stepId: step.id, done });
  }, [onDoneChange, step.id, done]);

  const go = (href: string): void => {
    void navigate(withTourPanel({ href, chapterId }));
  };
  const data = (allowed: boolean): StepViewData => ({
    id: step.id,
    title: resolveText(step.title),
    text: resolveText(step.text),
    // "Open it" would only repeat an action that goes to the same page.
    canOpen: hasDistinctOpenTarget({ step }),
    hasAnchor: step.anchor !== undefined,
    action: allowed && step.action ? { label: resolveText(step.action.label) } : undefined,
    done,
  });
  const view = (allowed: boolean): React.ReactElement => (
    <TourStepView
      step={data(allowed)}
      index={index}
      active={active}
      onSelect={onSelect}
      onOpen={() => {
        if (step.route) go(resolveRoute(step.route));
      }}
      onAction={() => {
        if (step.action) go(step.action.href);
      }}
    />
  );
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
  onBack,
  onMarkDone,
}: {
  model: TourModel;
  chapter: TourChapterDef;
  level: ChapterCardData["level"];
  stepDone: Record<string, (() => boolean | undefined) | undefined>;
  onBack: () => void;
  onMarkDone: () => void;
}): React.ReactElement {
  const verdicts = useVerdicts();
  const steps = useMemo(
    () => visibleSteps({ chapter, level, verdicts }),
    [chapter, level, verdicts],
  );
  const [activeId, setActiveId] = useState<string | undefined>(steps[0]?.id);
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

  const activeStep = steps.find((step) => step.id === activeId);
  return (
    <>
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
            active={step.id === activeId}
            doneHook={stepDone[`${chapter.id}/${step.id}`]}
            onSelect={() => setActiveId(step.id)}
            onDoneChange={onDoneChange}
          />
        ))}
      </TourChapterShell>
      <TourHighlight anchor={activeStep?.anchor} />
    </>
  );
}

/**
 * The tour right-hand panel (ShellRightPanelSlot, `?panel=tour`): a chapter
 * list, or one chapter's steps. A side panel, not an overlay, so it stays open
 * while the person clicks around. Esc closes it and focus returns to whatever
 * opened it.
 */
export function TourPanel({ onClose }: ShellRightPanelContext): React.ReactElement {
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

  // Focus: into the panel on open, back to the opener on close.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    rootRef.current?.focus();
    return () => {
      if (opener && opener !== document.body && opener.isConnected) {
        opener.focus();
      }
    };
  }, []);

  const entry = chapterId
    ? model.usable.find((candidate) => candidate.chapter.id === chapterId)
    : undefined;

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

  const cards = useMemo(
    () =>
      model.usable.map(({ chapter, level }) =>
        toCard({ model, chapter, level }),
      ),
    [model],
  );

  const { done } = actions;
  const markDone = useCallback(() => {
    if (chapterId) done({ chapterId });
  }, [done, chapterId]);

  let body: React.ReactElement;
  if (!model.ready) {
    body = (
      <p className="p-4 text-sm text-muted-foreground" role="status">
        Loading the tour for your access...
      </p>
    );
  } else if (chapterId && entry) {
    body = (
      <ChapterView
        key={`${entry.chapter.id}:${entry.level}`}
        model={model}
        chapter={entry.chapter}
        level={entry.level}
        stepDone={stepDone}
        onBack={back}
        onMarkDone={markDone}
      />
    );
  } else {
    body = (
      <>
        {chapterId && (
          <p className="px-4 pt-3 text-sm text-muted-foreground">
            That chapter is not available with your access.
          </p>
        )}
        <TourChapterListView
          chapters={cards}
          onOpen={({ chapterId: id }) => open({ chapterId: id })}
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
