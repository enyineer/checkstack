import type { Meta, StoryObj } from "@storybook/react";
import { useEffect } from "react";
import { TimeZoneBoundary } from "../src/components/TimeZoneBoundary";
import { formatDateTime } from "../src/formatting/date";
import {
  getTimeZonePreference,
  setTimeZonePreference,
} from "../src/formatting/time-zone";
import { Button } from "../src/components/Button";
import { useTimeZonePreference } from "../src/hooks/useTimeZonePreference";

/**
 * Remounts its subtree when the display time zone changes, so timestamps that
 * are formatted during render (plain functions, not subscribers) update at
 * once. Mounted once at the app root; change the zone below to see it work.
 */
const meta: Meta<typeof TimeZoneBoundary> = {
  title: "Components/Utility/TimeZoneBoundary",
  component: TimeZoneBoundary,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof TimeZoneBoundary>;

const MOMENT = new Date("2025-01-05T23:30:00Z");

function Demo() {
  const preference = useTimeZonePreference();
  useEffect(() => {
    const previous = getTimeZonePreference();
    return () => setTimeZonePreference({ preference: previous });
  }, []);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        {["utc", "Asia/Tokyo", "America/New_York"].map((zone) => (
          <Button
            key={zone}
            variant={preference === zone ? "primary" : "secondary"}
            size="sm"
            onClick={() => setTimeZonePreference({ preference: zone })}
          >
            {zone}
          </Button>
        ))}
      </div>
      <TimeZoneBoundary>
        <p className="text-sm">
          Last deploy: <strong>{formatDateTime(MOMENT)}</strong>
        </p>
      </TimeZoneBoundary>
    </div>
  );
}

export const SwitchingZones: Story = { render: () => <Demo /> };
