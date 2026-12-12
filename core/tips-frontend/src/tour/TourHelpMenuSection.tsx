import { TourHelpMenuSectionView } from "./TourHelpMenuSectionView";
import { useTourActions } from "./useTourActions";
import { useTourModel } from "./useTourModel";

/** The account menu's "Open the tour" entry for the signed-in person. */
export function TourHelpMenuSection(): React.ReactElement | null {
  const model = useTourModel();
  const actions = useTourActions({ model });
  if (!model.authenticated || !model.ready) return null;
  return (
    <TourHelpMenuSectionView
      newCount={model.newItems.length}
      onOpenAll={() => actions.open()}
    />
  );
}
