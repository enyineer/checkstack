import { useNavigate } from "react-router";
import { Palette } from "lucide-react";
import { DropdownMenuItem } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { themeRoutes } from "@checkstack/theme-common";

/** Account menu link to Settings > Appearance. */
export function AppearanceMenuItem() {
  const navigate = useNavigate();
  return (
    <DropdownMenuItem
      onClick={() => void navigate(resolveRoute(themeRoutes.routes.appearance))}
      icon={<Palette className="h-4 w-4" />}
    >
      Appearance
    </DropdownMenuItem>
  );
}
