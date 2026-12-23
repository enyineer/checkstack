import React from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "../../utils";
import { usePerformance } from "../PerformanceProvider";
import { useStableKeys } from "./useStableKeys";
import {
  dragAnnouncement,
  moveAnnouncement,
  moveAvailability,
  moveItem,
} from "./reorder.logic";

/**
 * The state and operations of an ordered step list. Host editors call
 * {@link useStepList} once and hand the result to {@link StepList}; they use
 * the same controller to add steps (`append` returns the key the new step
 * will render under, so its editor can be opened right away).
 *
 * Every edit goes through `onStepsChange` with a NEW array; the hook never keeps a
 * second copy of the steps. Keys are client-side only and follow a step across
 * edits, deletes, reorders and undo (see `useStableKeys`): they are never
 * written into the saved config.
 */
export interface StepListController<T> {
  steps: readonly T[];
  /** The stable key of every step, in order. */
  keys: readonly string[];
  /** Noun used in announcements ("Step", "Check"). */
  noun: string;
  /** Add a step at the end. Returns the stable key it renders under. */
  append: (step: T) => string;
  /** Insert a step at `index`. Returns its stable key. */
  insertAt: (args: { index: number; step: T }) => string;
  /** Clone the step at `index` right after itself (needs `cloneStep`). */
  duplicateAt: (index: number) => string | undefined;
  /** Replace the step at `index`. */
  update: (args: { index: number; step: T }) => void;
  /** Remove the step at `index`. */
  removeAt: (index: number) => void;
  /**
   * Move a step. Announces it to screen readers unless `announce` is false
   * (a drag announces itself).
   */
  move: (args: { from: number; to: number; announce?: boolean }) => void;
  /** Text of the polite live region ("Step 3 moved to position 2 of 5."). */
  message: string;
  /** Whether `cloneStep` was given (a Duplicate action makes sense). */
  canDuplicate: boolean;
  /** Label of a step for announcements and button names. */
  labelOf: (args: { step: T; index: number }) => string | undefined;
}

export function useStepList<T>({
  steps,
  onStepsChange,
  keyPrefix = "step",
  noun = "Step",
  cloneStep,
  getLabel,
}: {
  steps: readonly T[];
  onStepsChange: (next: T[]) => void;
  /** Prefix of the generated keys (keep unique per list on a page). */
  keyPrefix?: string;
  noun?: string;
  /**
   * Make a copy of a step with fresh ids. Omit to hide Duplicate. The host
   * owns this because ids are host rules (unique slugs, fresh nested ids).
   */
  cloneStep?: (args: { step: T; index: number }) => T;
  /** Human label of a step, used in announcements and button names. */
  getLabel?: (args: { step: T; index: number }) => string | undefined;
}): StepListController<T> {
  const { keys, claim } = useStableKeys({ items: steps, prefix: keyPrefix });
  const [announcement, setAnnouncement] = React.useState({ text: "", nonce: 0 });

  const labelOf = React.useCallback(
    ({ step, index }: { step: T; index: number }) => getLabel?.({ step, index }),
    [getLabel],
  );

  const insertAt = React.useCallback(
    ({ index, step }: { index: number; step: T }): string => {
      const at = Math.max(0, Math.min(steps.length, index));
      const key = claim({ item: step, index: at });
      onStepsChange([...steps.slice(0, at), step, ...steps.slice(at)]);
      return key;
    },
    [claim, onStepsChange, steps],
  );

  const move = React.useCallback(
    ({ from, to, announce = true }: { from: number; to: number; announce?: boolean }) => {
      const target = Math.max(0, Math.min(steps.length - 1, to));
      if (from === target || from < 0 || from >= steps.length) return;
      onStepsChange(moveItem({ items: steps, from, to: target }));
      if (!announce) return;
      setAnnouncement((current) => ({
        nonce: current.nonce + 1,
        text: moveAnnouncement({
          noun,
          label: labelOf({ step: steps[from] as T, index: from }),
          from,
          to: target,
          count: steps.length,
        }),
      }));
    },
    [labelOf, noun, onStepsChange, steps],
  );

  return {
    steps,
    keys,
    noun,
    append: (step) => insertAt({ index: steps.length, step }),
    insertAt,
    duplicateAt: (index) => {
      const original = steps[index];
      if (original === undefined || !cloneStep) return;
      return insertAt({
        index: index + 1,
        step: cloneStep({ step: original, index }),
      });
    },
    update: ({ index, step }) => {
      const next = [...steps];
      next[index] = step;
      onStepsChange(next);
    },
    removeAt: (index) => onStepsChange(steps.filter((_, i) => i !== index)),
    move,
    // A trailing zero-width space on every other message makes a repeated
    // identical sentence still count as a change for the live region.
    message: announcement.nonce % 2 === 0 ? announcement.text : `${announcement.text}\u200B`,
    canDuplicate: cloneStep !== undefined,
    labelOf,
  };
}

/** What `renderStep` receives for one step. */
export interface StepRenderArgs<T> {
  step: T;
  index: number;
  /** The stable key (React key, drag id, panel item id). */
  stepKey: string;
  count: number;
  /** 1-based position, for "Step 3 of 5" labels. */
  position: number;
  isDragging: boolean;
  /**
   * Spread onto the drag handle button (`ActionCard` does this for its
   * `dragHandleProps`). Undefined while the list is disabled.
   */
  dragHandleProps:
    | (React.HTMLAttributes<HTMLButtonElement> & {
        ref?: React.Ref<HTMLButtonElement>;
      })
    | undefined;
  /** Move up / down handlers (a handler is undefined at the list's edge). */
  reorder:
    | { onMoveUp?: () => void; onMoveDown?: () => void; label?: string }
    | undefined;
  onStepChange: (next: T) => void;
  onDelete: () => void;
  /** Undefined when the list was given no `cloneStep`, or is disabled. */
  onDuplicate: (() => void) | undefined;
}

export interface StepListProps<T> {
  list: StepListController<T>;
  renderStep: (args: StepRenderArgs<T>) => React.ReactNode;
  /** Read-only: no drag, move, duplicate or delete handlers are handed out. */
  disabled?: boolean;
  /** Shown while the list is empty. */
  emptyState?: React.ReactNode;
  className?: string;
}

/**
 * A vertical, reorderable list of step cards. It owns drag and drop (pointer
 * AND keyboard: focus a handle, press Space, use the arrow keys, Space to
 * drop), the Move up / Move down handlers, stable keys and the screen reader
 * announcements ("Step 3 moved to position 2 of 5."). It knows nothing about
 * what a step is: `renderStep` draws each one, typically an `ActionCard` with
 * the spread `dragHandleProps` and `reorder`.
 *
 * @example
 * ```tsx
 * const [steps, setSteps] = useState([{ name: "Request" }]);
 * const list = useStepList({ steps, onStepsChange: setSteps, keyPrefix: "http", getLabel: ({ step }) => step.name });
 * <StepList
 *   list={list}
 *   renderStep={({ step, stepKey, dragHandleProps, reorder, onDelete }) => (
 *     <ActionCard id={stepKey} title={step.name} dragHandleProps={dragHandleProps}
 *       reorder={reorder} onDelete={onDelete}>
 *       <Input value={step.name} readOnly />
 *     </ActionCard>
 *   )}
 * />
 * ```
 */
export function StepList<T>({
  list,
  renderStep,
  disabled,
  emptyState,
  className,
}: StepListProps<T>): React.ReactElement {
  const { steps, keys, noun } = list;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const labelAt = React.useCallback(
    (index: number): string | undefined => {
      const step = steps[index];
      return step === undefined ? undefined : list.labelOf({ step, index });
    },
    [list, steps],
  );

  const announcements = React.useMemo<Announcements>(() => {
    const indexOf = (id: string | number): number => keys.indexOf(String(id));
    const count = steps.length;
    return {
      onDragStart: ({ active }) =>
        dragAnnouncement({
          kind: "start",
          noun,
          label: labelAt(indexOf(active.id)),
          index: indexOf(active.id),
          count,
        }),
      onDragOver: ({ active, over }) =>
        over
          ? dragAnnouncement({
              kind: "over",
              noun,
              label: labelAt(indexOf(active.id)),
              index: indexOf(active.id),
              overIndex: indexOf(over.id),
              count,
            })
          : undefined,
      onDragEnd: ({ active, over }) =>
        dragAnnouncement({
          kind: "drop",
          noun,
          label: labelAt(indexOf(active.id)),
          index: indexOf(active.id),
          overIndex: over ? indexOf(over.id) : undefined,
          count,
        }),
      onDragCancel: ({ active }) =>
        dragAnnouncement({
          kind: "cancel",
          noun,
          label: labelAt(indexOf(active.id)),
          index: indexOf(active.id),
          count,
        }),
    };
  }, [keys, labelAt, noun, steps.length]);

  const handleDragEnd = (event: DragEndEvent) => {
    if (!event.over || event.active.id === event.over.id) return;
    const from = keys.indexOf(String(event.active.id));
    const to = keys.indexOf(String(event.over.id));
    if (from === -1 || to === -1) return;
    // dnd-kit announces the drop itself; no second live-region message.
    list.move({ from, to, announce: false });
  };

  return (
    <div className={cn("space-y-2", className)}>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
        accessibility={{
          announcements,
          screenReaderInstructions: {
            draggable: `To reorder, focus the drag handle of a ${noun.toLowerCase()}, press Space, use the arrow keys, then press Space again to drop it. You can also use the Move up and Move down buttons.`,
          },
        }}
      >
        <SortableContext items={[...keys]} strategy={verticalListSortingStrategy}>
          {steps.map((step, index) => (
            <SortableStep
              key={keys[index]}
              stepKey={keys[index]!}
              disabled={disabled}
            >
              {({ dragHandleProps, isDragging }) => {
                const { canMoveUp, canMoveDown } = moveAvailability({
                  index,
                  count: steps.length,
                });
                return renderStep({
                  step,
                  index,
                  stepKey: keys[index]!,
                  count: steps.length,
                  position: index + 1,
                  isDragging,
                  dragHandleProps,
                  reorder: disabled
                    ? undefined
                    : {
                        label: labelAt(index),
                        onMoveUp: canMoveUp
                          ? () => list.move({ from: index, to: index - 1 })
                          : undefined,
                        onMoveDown: canMoveDown
                          ? () => list.move({ from: index, to: index + 1 })
                          : undefined,
                      },
                  onStepChange: (next) => list.update({ index, step: next }),
                  onDelete: () => list.removeAt(index),
                  onDuplicate:
                    disabled || !list.canDuplicate
                      ? undefined
                      : () => list.duplicateAt(index),
                });
              }}
            </SortableStep>
          ))}
        </SortableContext>
      </DndContext>
      {steps.length === 0 && emptyState}
      {/* Polite live region for moves made with the buttons. */}
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {list.message}
      </div>
    </div>
  );
}

const SortableStep: React.FC<{
  stepKey: string;
  disabled?: boolean;
  children: (args: {
    dragHandleProps: StepRenderArgs<unknown>["dragHandleProps"];
    isDragging: boolean;
  }) => React.ReactNode;
}> = ({ stepKey, disabled, children }) => {
  const { isLowPower } = usePerformance();
  const sortable = useSortable({ id: stepKey, disabled });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(sortable.transform),
    // Low power: rows jump to their place instead of sliding.
    transition: isLowPower ? undefined : sortable.transition,
  };
  return (
    <div
      ref={sortable.setNodeRef}
      style={style}
      className={cn(sortable.isDragging && "relative z-10")}
    >
      {children({
        isDragging: sortable.isDragging,
        dragHandleProps: disabled
          ? undefined
          : {
              ...sortable.attributes,
              ...sortable.listeners,
              ref: sortable.setActivatorNodeRef,
            },
      })}
    </div>
  );
};
