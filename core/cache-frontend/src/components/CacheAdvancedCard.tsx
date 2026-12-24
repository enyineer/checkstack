import { useState } from "react";
import {
  Card,
  CardContent,
  Disclosure,
  FactList,
  SegmentedControl,
  Subheading,
} from "@checkstack/ui";
import { CacheEntriesTable } from "./CacheEntriesTable";

const SORTS = [
  { value: "biggest", label: "Biggest" },
  { value: "newest", label: "Newest" },
] as const;

type SortBy = (typeof SORTS)[number]["value"];

/**
 * What only someone who looks into a problem needs: what is in the cache and
 * what the words mean. Closed until asked for, so nothing is read before that.
 */
export const CacheAdvancedCard = () => {
  const [sortBy, setSortBy] = useState<SortBy>("biggest");
  return (
    <Card>
      <CardContent className="pt-[var(--d-pad)]">
        <Disclosure label="Advanced" summary="Entries and tips">
          <div className="mt-4 space-y-6">
            <div className="space-y-3">
              <Subheading>Entries</Subheading>
              {/* A segmented control, not tabs: the page has section tabs. */}
              <SegmentedControl
                ariaLabel="Sort entries"
                options={[...SORTS]}
                value={sortBy}
                onValueChange={setSortBy}
              />
              <CacheEntriesTable sortBy={sortBy} />
            </div>
            <div className="space-y-3">
              <Subheading>Tips</Subheading>
              <FactList
                layout="stacked"
                facts={[
                  {
                    label: "Hit rate",
                    value:
                      "How often data was found in the cache. It is low right after a start and rises by itself.",
                  },
                  {
                    label: "Most entries",
                    value:
                      "Raise it if the cache is always full and the hit rate stays low. More entries need more memory.",
                  },
                  {
                    label: "Expires in",
                    value: "Every entry removes itself after a while, so old data never stays for long.",
                  },
                ]}
              />
            </div>
          </div>
        </Disclosure>
      </CardContent>
    </Card>
  );
};
