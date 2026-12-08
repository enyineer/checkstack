import { useSearchParams } from "react-router";
import { HealthCheckIDEPage } from "./HealthCheckIDEPage";
import { StrategyPickerPage } from "./StrategyPickerPage";
import { resolveCreateStep } from "./configEditing.logic";

/**
 * The create route (`/health-checks/new`): the strategy picker, then - once
 * the picker hands over `?strategy=<id>` - the editor for the unsaved check.
 */
export function HealthCheckCreatePage() {
  const [searchParams] = useSearchParams();
  return resolveCreateStep({ search: searchParams }) === "editor" ? (
    <HealthCheckIDEPage />
  ) : (
    <StrategyPickerPage />
  );
}
