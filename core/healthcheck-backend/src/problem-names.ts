/**
 * The names a health-check problem stores (in its title, evidence, story and
 * timeline). A run that cannot resolve a name uses the last known one, else
 * neutral words; a later run that knows it corrects what was stored. A record's
 * id is never stored as its name.
 */
import { isMissingName, unknownName } from "@checkstack/common";
import type {
  HealthCheckProblemEvidence,
  HealthCheckProblemKey,
} from "@checkstack/healthcheck-common";
import type { ProblemCorrectedWording, ProblemStoredWording } from "@checkstack/problems-backend-api";

/** The names a caller could resolve; an unresolved one is left out. */
export interface HealthProblemNames {
  checkName?: string;
  systemName?: string;
  environmentName?: string;
}

/** The names a problem's wording is written with. */
export interface ResolvedProblemNames {
  checkName: string;
  systemName: string;
  /** `null` for the slice without an environment. */
  environmentName: string | null;
}

export function healthProblemTitle({
  checkName,
  systemName,
  environmentName,
}: ResolvedProblemNames): string {
  return `${checkName} failing on ${environmentName ? `${systemName} (${environmentName})` : systemName}`;
}

/** `name` when it is a real name of the record `id`. */
function real({
  name,
  id,
  thing,
}: {
  name: string | null | undefined;
  id: string;
  thing: string;
}): string | undefined {
  return name && !isMissingName({ name, id, thing }) ? name : undefined;
}

function pickName({
  now,
  before,
  id,
  thing,
}: {
  now: string | undefined;
  before: string | null | undefined;
  id: string;
  thing: string;
}): string {
  return real({ name: now, id, thing }) ?? real({ name: before, id, thing }) ?? unknownName({ thing });
}

/** The stored name, or the known one when the stored one is no name. */
function correctedName({
  name,
  known,
  id,
  thing,
}: {
  name: string;
  known: string | undefined;
  id: string;
  thing: string;
}): string {
  return known !== undefined && isMissingName({ name, id, thing }) ? known : name;
}

/** The names to write: the resolved one, else the last known one, else neutral words. */
export function fillProblemNames({
  key,
  known,
  lastKnown,
}: {
  key: HealthCheckProblemKey;
  known: HealthProblemNames;
  lastKnown?: HealthCheckProblemEvidence | null;
}): ResolvedProblemNames {
  return {
    checkName: pickName({
      now: known.checkName,
      before: lastKnown?.checkName,
      id: key.configurationId,
      thing: "check",
    }),
    systemName: pickName({
      now: known.systemName,
      before: lastKnown?.systemName,
      id: key.systemId,
      thing: "system",
    }),
    environmentName:
      key.environmentId === null
        ? null
        : pickName({
            now: known.environmentName,
            before: lastKnown?.environmentName,
            id: key.environmentId,
            thing: "environment",
          }),
  };
}

/**
 * The corrected wording of one stored problem, or null when it has no name to
 * correct. Only a stored name that is no name (an id, the neutral words) is
 * replaced: a real one stays as it was when the problem saw it. `known` may
 * also carry neutral words, for a record that no longer exists.
 */
export function correctHealthProblemWording({
  stored,
  known,
}: {
  stored: ProblemStoredWording<HealthCheckProblemKey, HealthCheckProblemEvidence>;
  known: HealthProblemNames;
}): ProblemCorrectedWording<HealthCheckProblemEvidence> | null {
  const { key } = stored;
  const replacedCheckNames = new Set<string>();
  let changed = false;
  const fix = (evidence: HealthCheckProblemEvidence): HealthCheckProblemEvidence => {
    const checkName = correctedName({
      name: evidence.checkName,
      known: known.checkName,
      id: key.configurationId,
      thing: "check",
    });
    if (checkName !== evidence.checkName) replacedCheckNames.add(evidence.checkName);
    const corrected = {
      ...evidence,
      checkName,
      systemName: correctedName({
        name: evidence.systemName,
        known: known.systemName,
        id: key.systemId,
        thing: "system",
      }),
      environmentName:
        key.environmentId === null || evidence.environmentName === null
          ? evidence.environmentName
          : correctedName({
              name: evidence.environmentName,
              known: known.environmentName,
              id: key.environmentId,
              thing: "environment",
            }),
    };
    changed ||=
      corrected.checkName !== evidence.checkName ||
      corrected.systemName !== evidence.systemName ||
      corrected.environmentName !== evidence.environmentName;
    return corrected;
  };
  const evidenceAtOpen = fix(stored.evidenceAtOpen);
  const evidenceLatest = fix(stored.evidenceLatest);
  const evidenceAtClose = stored.evidenceAtClose ? fix(stored.evidenceAtClose) : null;
  const title = healthProblemTitle(evidenceLatest);
  // A clear report replaces the evidence but keeps the title, so a title can
  // still carry an id although the latest evidence has the name.
  const titleHasNoName = [
    key.configurationId,
    key.systemId,
    ...(key.environmentId === null ? [] : [key.environmentId]),
    unknownName({ thing: "check" }),
    unknownName({ thing: "system" }),
    unknownName({ thing: "environment" }),
  ].some((missing) => stored.title.includes(missing));
  if (!changed && !(titleHasNoName && title !== stored.title)) return null;
  return {
    title,
    openedTitle: healthProblemTitle(evidenceAtOpen),
    evidenceAtOpen,
    evidenceLatest,
    evidenceAtClose,
    storyText: (value) =>
      known.checkName !== undefined && replacedCheckNames.has(value) ? known.checkName : value,
  };
}
