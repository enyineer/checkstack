import type { CacheRuntimeStats } from "@checkstack/cache-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Disclosure,
  QueryErrorState,
  StatTile,
  StatusBadge,
  formatBytes,
  formatNumber,
} from "@checkstack/ui";
import { AlertTriangle } from "lucide-react";
import { cacheStateText, type CacheNotice } from "./cacheWording.logic";

const hitRate = ({ hits, misses }: { hits: number; misses: number }): string | undefined =>
  hits + misses === 0 ? undefined : `${((hits / (hits + misses)) * 100).toFixed(1)}%`;

/** Only the figures this cache can give; a cache that counts nothing gets no tiles. */
const tilesOf = ({ stats }: { stats: CacheRuntimeStats | undefined }) => {
  if (!stats) return [];
  const { hits, misses, keyCount, sizeBytes } = stats;
  const rate = hits !== null && misses !== null ? hitRate({ hits, misses }) : undefined;
  return [
    ...(keyCount === null
      ? []
      : [{ label: "Entries", value: formatNumber(keyCount), note: "stored right now" }]),
    ...(sizeBytes === null
      ? []
      : [{ label: "Size", value: formatBytes(sizeBytes), note: "of all entries" }]),
    ...(rate === undefined
      ? []
      : [{ label: "Hit rate", value: rate, note: "of lookups found an entry" }]),
  ];
};

/**
 * The top of the cache section: one state, what it runs on and its figures,
 * then at most one box with something to act on.
 */
export const CacheStatusCard = ({
  backendName,
  stats,
  notice,
  error,
  onRetry,
}: {
  /** The readable name of the active cache; `undefined` while it loads. */
  backendName: string | undefined;
  stats: CacheRuntimeStats | undefined;
  notice: CacheNotice | undefined;
  error?: unknown;
  onRetry: () => void;
}) => {
  const broken = notice?.tone === "danger";
  const tiles = broken ? [] : tilesOf({ stats });
  const loading = stats === undefined && !broken;
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Cache</CardTitle>
          <CardDescription>
            Short-lived copies of data, so pages open faster.
            {backendName !== undefined && ` You use: ${backendName}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error === undefined ? (
            <>
              <StatusBadge
                status={broken ? "down" : loading ? "neutral" : "up"}
                label={broken ? "Not working" : loading ? "Loading…" : cacheStateText({ stats })}
              />
              {tiles.length > 0 && (
                <div className="grid gap-3 sm:grid-cols-3">
                  {tiles.map((tile) => (
                    <StatTile key={tile.label} {...tile} />
                  ))}
                </div>
              )}
              {stats !== undefined && !broken && tiles.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  This cache does not report any numbers.
                </p>
              )}
            </>
          ) : (
            <QueryErrorState compact error={error} resource="cache status" onRetry={onRetry} />
          )}
        </CardContent>
      </Card>
      {notice && (
        <Alert tone={notice.tone}>
          <AlertIcon>
            <AlertTriangle className="h-5 w-5" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>{notice.title}</AlertTitle>
            <AlertDescription>{notice.description}</AlertDescription>
            {notice.details !== undefined && (
              <Disclosure label="Show details" className="mt-2">
                <p className="mt-1 break-words text-xs text-muted-foreground">{notice.details}</p>
              </Disclosure>
            )}
          </AlertContent>
        </Alert>
      )}
    </div>
  );
};
