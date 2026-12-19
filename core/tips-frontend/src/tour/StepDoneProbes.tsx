import { useEffect } from "react";
import { clearVerdict, publishVerdict } from "./verdict-store";

/**
 * Runs one step's done-detection hook and publishes the answer in the verdict
 * store (`loading` while unknown, `allowed` meaning done). Hook count is
 * constant per probe.
 */
function StepDoneProbe({
  storeKey,
  useDone,
}: {
  storeKey: string;
  useDone: () => boolean | undefined;
}): null {
  const done = useDone();
  useEffect(() => {
    publishVerdict({
      key: storeKey,
      verdict: { loading: done === undefined, allowed: done === true },
    });
  }, [storeKey, done]);
  useEffect(() => () => clearVerdict({ key: storeKey }), [storeKey]);
  return null;
}

/**
 * Mounts a probe per step that has done detection, so "is this chapter
 * already done?" is known outside the panel (the Home card, the list, the
 * prompt). The keys are `<chapterId>/<stepId>`, as in `stepDone`.
 */
export function StepDoneProbes({
  stepDone,
}: {
  stepDone: Record<string, (() => boolean | undefined) | undefined>;
}): React.ReactElement {
  return (
    <>
      {Object.entries(stepDone).flatMap(([key, useDone]) =>
        useDone
          ? [<StepDoneProbe key={key} storeKey={`done:${key}`} useDone={useDone} />]
          : [],
      )}
    </>
  );
}
