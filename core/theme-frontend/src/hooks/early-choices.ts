/**
 * What the user changed on this page since signing in.
 *
 * The stored preferences arrive some time after the page is usable. A value
 * chosen before that is newer than the one on its way, so the synchronizers
 * leave it alone instead of switching it back.
 */
export type PreferenceField = "theme" | "density" | "reduceMotion" | "timeZone";

const chosen = new Set<PreferenceField>();

export const noteChoice = ({ field }: { field: PreferenceField }): void => {
  chosen.add(field);
};

export const wasChosen = ({ field }: { field: PreferenceField }): boolean => chosen.has(field);

/** On sign-out: the next user's stored values apply again. */
export const forgetChoices = (): void => chosen.clear();
