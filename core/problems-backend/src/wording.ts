/**
 * Correcting the stored wording of a problem whose source could not name a
 * record when it reported (`ProblemKindHandle.correctWording`). Pure.
 */
import {
  ProblemStorySchema,
  type ProblemEvidence,
  type ProblemKey,
  type ProblemKind,
  type ProblemStory,
} from "@checkstack/problems-common";
import type { ProblemKindHandle } from "@checkstack/problems-backend-api";

/** The stored columns of a problem that may name a record. */
export interface WordingColumns {
  key: Record<string, unknown>;
  keyVersion: number;
  title: string;
  evidenceVersion: number;
  evidenceAtOpen: Record<string, unknown>;
  evidenceLatest: Record<string, unknown>;
  evidenceAtClose: Record<string, unknown> | null;
  storyAtOpen: ProblemStory | null;
  storyLatest: ProblemStory | null;
  storyAtClose: ProblemStory | null;
}

export interface WordingChange {
  columns: Pick<
    WordingColumns,
    | "title"
    | "evidenceVersion"
    | "evidenceAtOpen"
    | "evidenceLatest"
    | "evidenceAtClose"
    | "storyAtOpen"
    | "storyLatest"
    | "storyAtClose"
  >;
  openedTitle: string;
}

export type CorrectStoredWording = (row: WordingColumns) => Promise<WordingChange | null>;

function mapParams({ value, map }: { value: unknown; map: (text: string) => string }): unknown {
  if (Array.isArray(value)) return value.map((item) => mapParams({ value: item, map }));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([field, entry]) => [
      field,
      field === "params" && typeof entry === "object" && entry !== null
        ? Object.fromEntries(
            Object.entries(entry).map(([name, param]) => [
              name,
              typeof param === "string" ? map(param) : param,
            ]),
          )
        : mapParams({ value: entry, map }),
    ]),
  );
}

/** A kind's `correct`, as the store applies it to one stored row. */
export function storedCorrection<TKey extends ProblemKey, TEvidence extends ProblemEvidence>({
  kind,
  correct,
}: {
  kind: ProblemKind<TKey, TEvidence>;
  correct: Parameters<ProblemKindHandle<TKey, TEvidence>["correctWording"]>[0]["correct"];
}): CorrectStoredWording {
  return async (row) => {
    const evidence = (data: Record<string, unknown>) =>
      kind.evidence.parse({ version: row.evidenceVersion, data });
    const corrected = correct({
      key: await kind.key.parse({ version: row.keyVersion, data: row.key }),
      title: row.title,
      evidenceAtOpen: await evidence(row.evidenceAtOpen),
      evidenceLatest: await evidence(row.evidenceLatest),
      evidenceAtClose: row.evidenceAtClose ? await evidence(row.evidenceAtClose) : null,
    });
    if (!corrected) return null;
    const story = (stored: ProblemStory | null) =>
      stored ? ProblemStorySchema.parse(mapParams({ value: stored, map: corrected.storyText })) : null;
    return {
      openedTitle: corrected.openedTitle,
      columns: {
        title: corrected.title,
        evidenceVersion: kind.evidence.version,
        evidenceAtOpen: corrected.evidenceAtOpen,
        evidenceLatest: corrected.evidenceLatest,
        evidenceAtClose: corrected.evidenceAtClose,
        storyAtOpen: story(row.storyAtOpen),
        storyLatest: story(row.storyLatest),
        storyAtClose: story(row.storyAtClose),
      },
    };
  };
}
