import { Palette } from "lucide-react";
import { Card, CardContent, PageLayout } from "@checkstack/ui";
import { ThemeToggleMenuItem } from "./ThemeToggleMenuItem";
import { DensityToggleMenuItem } from "./DensityToggleMenuItem";
import { PerformanceToggleMenuItem } from "./PerformanceToggleMenuItem";

/**
 * Settings > Personal > Appearance: theme, density and reduce motion. These
 * used to be toggles in the account menu; the menu now links here.
 */
export function AppearancePage() {
  return (
    <PageLayout
      title="Appearance"
      icon={Palette}
      subtitle="Theme, density and motion for this account"
    >
      <Card className="max-w-2xl">
        <CardContent className="divide-y divide-border p-0">
          <div className="py-2">
            <ThemeToggleMenuItem />
          </div>
          <div className="py-2">
            <DensityToggleMenuItem />
          </div>
          <div className="py-2">
            <PerformanceToggleMenuItem />
          </div>
        </CardContent>
      </Card>
    </PageLayout>
  );
}
