import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CircleAlert, ShieldCheck } from "lucide-react";
import { userFacingErrorText } from "@checkstack/common";
import { usePluginClient } from "@checkstack/frontend-api";
import { AuthApi, scopesAtWriteLevel } from "@checkstack/auth-common";
import type { McpWriteToolsPolicy } from "@checkstack/auth-common";
import { getAuthClientLazy } from "../lib/auth-client";
import {
  consentWriteLevelOptions,
  displayScopes,
  hasSignedOAuthQuery,
  readClientName,
  readOAuthRequestDetails,
  resolveOAuthRedirect,
} from "../lib/oauth-flow.logic";
import {
  Button,
  CardContent,
  CardFooter,
  Badge,
  IdText,
  QueryErrorState,
  RadioGroup,
  RadioGroupItem,
  Spinner,
} from "@checkstack/ui";
import { AuthCardHeader } from "./AuthCardHeader";
import { AuthFailure, AuthLandingCard, AuthMessageCard } from "./AuthLandingCard";

/** The answer to this request was not accepted, mostly because it is too old. */
const CONNECT_AGAIN =
  "This did not work. Go back to the app you came from and connect again.";

/**
 * OAuth 2.1 consent screen for the AI platform's Authorization Server.
 *
 * better-auth's OAuth provider redirects the interactive authorization-code
 * flow to `consentPage` (configured as `/auth/oauth-consent`) with the original
 * authorize parameters (`client_id`, `scope`, ...) plus a server signature
 * (`sig`). This page renders the requesting client and scopes, then POSTs the
 * decision to `/oauth2/consent`; the auth client's `oauthProviderClient()`
 * plugin attaches the signed query as `oauth_query` so the server can bind the
 * decision to this exact request. The server answers `{ redirect: true, url }`
 * (the client's redirect URI with the code, or an error) which is followed.
 *
 * The user also picks the write level for THIS connection here. The level is
 * returned as a scope (see `MCP_WRITE_TOOLS_SCOPES`) so it is stored with the
 * grant and the MCP server can enforce `min(choice, admin ceiling)` on every
 * call. Options are limited to the admin ceiling, and the default is read-only.
 *
 * The decision endpoint requires the user's session cookie, which the auth
 * client sends.
 */
export const OAuthConsentPage = () => {
  const [searchParams] = useSearchParams();
  const request = readOAuthRequestDetails(searchParams.toString());
  const isSigned = hasSignedOAuthQuery(searchParams.toString());
  const authClient = usePluginClient(AuthApi);

  const [loading, setLoading] = useState<"accept" | "deny" | undefined>();
  const [error, setError] = useState<string>();
  const [writeLevel, setWriteLevel] = useState<McpWriteToolsPolicy>();

  const requestedScopes = request?.scopes ?? [];
  const clientId = request?.clientId;
  // The admin ceiling: the most any connection may change. Read from the
  // signed-in user's own connection info (a plain user read). Until it is known
  // the connection cannot be allowed: the page could not say what it may change.
  // false-all-clear-safe: the "names nothing in particular" line reflects the request's
  // query string, not this read; a failed read only hides the write-level
  // options, it never claims the account has nothing.
  const connectionInfo = authClient.getMcpConnectionInfo.useGatedQuery({});
  const ceiling: McpWriteToolsPolicy | undefined =
    connectionInfo.state === "ready"
      ? connectionInfo.data.writeToolsCeiling
      : undefined;

  const options = ceiling
    ? consentWriteLevelOptions({ ceiling, requestedScopes })
    : [];

  // Default to the weakest level offered (read-only when the client asked for
  // its marker). The selection is derived from state, so it stays valid while
  // the ceiling loads and the options appear.
  const selectedLevel = writeLevel ?? options[0]?.level;
  // Exactly what Allow grants; also what the page lists.
  const grantedScopes = scopesAtWriteLevel({
    scopes: requestedScopes,
    level: selectedLevel ?? "none",
  });
  const shownScopes = displayScopes(grantedScopes);

  // The client's self-registered display name (DCR `client_name`), so the user
  // sees "Claude Code" rather than a random client id. It is asserted by the
  // client itself, so the id stays visible next to it.
  const [clientName, setClientName] = useState<string>();
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    void getAuthClientLazy()
      .$fetch("/oauth2/public-client", {
        method: "GET",
        query: { client_id: clientId },
      })
      .then((res) => {
        if (!cancelled) setClientName(readClientName(res.data));
      })
      .catch(() => {
        // Name is cosmetic; the id is shown regardless.
      });
    return () => {
      cancelled = true;
    };
  }, [clientId]);

  const submit = async (accept: boolean) => {
    setError(undefined);
    setLoading(accept ? "accept" : "deny");
    try {
      const res = await getAuthClientLazy().$fetch("/oauth2/consent", {
        method: "POST",
        // Always name the scopes: without them the server would grant
        // everything the app asked for.
        body: accept ? { accept, scope: grantedScopes.join(" ") } : { accept },
      });
      if (res.error) {
        setError(
          userFacingErrorText({
            error: res.error,
            fallback: CONNECT_AGAIN,
          }),
        );
        return;
      }
      const url = resolveOAuthRedirect(res.data);
      if (url) {
        globalThis.location.href = url;
        return;
      }
      setError(CONNECT_AGAIN);
    } catch (error_) {
      setError(userFacingErrorText({ error: error_, fallback: CONNECT_AGAIN }));
    } finally {
      setLoading(undefined);
    }
  };

  if (!isSigned || !clientId) {
    return (
      <AuthMessageCard
        icon={<CircleAlert className="h-5 w-5 text-destructive" />}
        title="This link is incomplete"
        description="Go back to the app you came from and connect again."
        action={
          <Button className="w-full" asChild>
            <Link to="/">Go to Checkstack</Link>
          </Button>
        }
      />
    );
  }

  return (
      <AuthLandingCard>
        <AuthCardHeader
          icon={<ShieldCheck className="h-5 w-5 text-primary" />}
          title="Allow access?"
          description={
            <>
              <span className="font-medium text-foreground">
                {clientName ?? "An unnamed application"}
              </span>{" "}
              wants to use your Checkstack account.
              {clientName && (
                <span className="block pt-1 text-xs">
                  App ID: <IdText value={clientId} />
                </span>
              )}
            </>
          }
        />
        <CardContent className="space-y-4">
          {error && <AuthFailure>{error}</AuthFailure>}

          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              It can act in your name. This is what it gets:
            </p>
            {shownScopes.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {shownScopes.map((s) => (
                  <Badge key={s} variant="secondary">
                    {s}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground italic">
                {ceiling !== undefined && grantedScopes.length === 0
                  ? "Nothing. It asks only to change things, and this connection may not."
                  : "It names nothing in particular."}
              </p>
            )}
            <p className="text-xs text-muted-foreground pt-2">
              It can never do more than your own account.
            </p>
          </div>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">
              What may this connection change?
            </legend>
            {connectionInfo.state === "error" ? (
              <QueryErrorState
                error={connectionInfo.error}
                onRetry={() => void connectionInfo.refetch()}
                resource="what this connection may change"
              />
            ) : ceiling === undefined ? (
              <Spinner label="Loading options..." />
            ) : options.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                This connection can only read.
              </p>
            ) : (
              <div className="space-y-2">
                <RadioGroup
                  ariaLabel="What may this connection change?"
                  value={selectedLevel}
                  onValueChange={(level) => {
                    const chosen = options.find((option) => option.level === level);
                    if (chosen) setWriteLevel(chosen.level);
                  }}
                >
                  {options.map((option) => (
                    <RadioGroupItem
                      key={option.level}
                      value={option.level}
                      label={<span className="font-medium">{option.label}</span>}
                      description={option.description}
                    />
                  ))}
                </RadioGroup>
                <p className="text-xs text-muted-foreground">
                  This choice applies to this connection only. You can change it
                  by reconnecting, or revoke the connection under Sessions and
                  connected apps.
                </p>
              </div>
            )}
          </fieldset>
        </CardContent>
        <CardFooter className="flex gap-3">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={loading !== undefined}
            onClick={() => submit(false)}
          >
            {loading === "deny" ? "Denying..." : "Deny"}
          </Button>
          <Button
            variant="primary"
            className="flex-1"
            disabled={
              loading !== undefined ||
              ceiling === undefined ||
              grantedScopes.length === 0
            }
            onClick={() => submit(true)}
          >
            {loading === "accept" ? "Allowing..." : "Allow"}
          </Button>
        </CardFooter>
      </AuthLandingCard>
  );
};
