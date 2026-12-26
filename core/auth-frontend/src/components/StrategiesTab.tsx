import React from "react";
import { Link } from "react-router";
import { Shield } from "lucide-react";
import { resolveRoute } from "@checkstack/common";
import { authRoutes } from "@checkstack/auth-common";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  AlertTitle,
  Button,
  SettingsSection,
  DynamicIcon,
  OnOffBadge,
} from "@checkstack/ui";
import type { AuthStrategy } from "../api";
import {
  noMethodEnabled,
  presentStrategyStatus,
  strategyActionLabel,
  strategyUserCountLabel,
} from "./sign-in-method-setup.logic";

export interface StrategiesTabProps {
  strategies: AuthStrategy[];
  canManageStrategies: boolean;
}

/**
 * The sign-in methods as compact rows: icon, name, what it is, who uses it and
 * whether it is on. Each opens its own setup page; there is no form here.
 */
export const StrategiesTab: React.FC<StrategiesTabProps> = ({
  strategies,
  canManageStrategies,
}) => {
  return (
    <div className="space-y-4">
      {noMethodEnabled({ strategies }) && (
        <Alert tone="warning">
          <AlertIcon>
            <Shield className="h-4 w-4" />
          </AlertIcon>
          <AlertContent>
            <AlertTitle>No sign-in method is on</AlertTitle>
            <AlertDescription>
              Nobody can sign in. Turn on at least one sign-in method.
            </AlertDescription>
          </AlertContent>
        </Alert>
      )}

      <SettingsSection id="strategies" title="Sign-in methods">
        <ul aria-label="Sign-in methods" className="divide-y divide-border">
          {strategies.map((strategy) => {
            const status = presentStrategyStatus({ strategy });
            return (
              <li
                key={strategy.id}
                data-testid={`sign-in-method-${strategy.id}`}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
              >
                <DynamicIcon
                  name={strategy.icon}
                  className="size-5 shrink-0 text-muted-foreground"
                />
                <div className="min-w-0 flex-1 basis-56">
                  <div className="text-sm font-medium text-foreground">{strategy.label}</div>
                  {strategy.description && (
                    <div className="text-xs text-muted-foreground">{strategy.description}</div>
                  )}
                </div>
                <span className="text-xs text-muted-foreground">
                  {strategyUserCountLabel({ userCount: strategy.userCount })}
                </span>
                {status === "not-set-up" ? (
                  <span className="text-xs text-muted-foreground">Not set up</span>
                ) : (
                  <OnOffBadge size="sm" on={status === "on"} />
                )}
                {canManageStrategies && (
                  <Button asChild variant="secondary" size="sm">
                    <Link
                      to={resolveRoute(authRoutes.routes.strategyEdit, { strategyId: strategy.id })}
                      aria-label={`${strategyActionLabel({ strategy })} ${strategy.label}`}
                    >
                      {strategyActionLabel({ strategy })}
                    </Link>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </SettingsSection>

      {!canManageStrategies && (
        <p className="text-xs text-muted-foreground">
          You cannot change the sign-in methods.
        </p>
      )}
    </div>
  );
};
