import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { ShieldCheck, AlertCircle } from "lucide-react";
import { extractErrorMessage } from "@checkstack/common";
import { getAuthClientLazy } from "../lib/auth-client";
import {
  hasSignedOAuthQuery,
  readClientName,
  readOAuthRequestDetails,
  resolveOAuthRedirect,
} from "../lib/oauth-flow.logic";
import {
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  Badge,
} from "@checkstack/ui";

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
 * The decision endpoint requires the user's session cookie, which the auth
 * client sends.
 */
export const OAuthConsentPage = () => {
  const [searchParams] = useSearchParams();
  const request = readOAuthRequestDetails(searchParams.toString());
  const isSigned = hasSignedOAuthQuery(searchParams.toString());

  const [loading, setLoading] = useState<"accept" | "deny" | undefined>();
  const [error, setError] = useState<string>();

  const scopes = request?.scopes ?? [];
  const clientId = request?.clientId;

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
        body: { accept },
      });
      if (res.error) {
        setError(
          res.error.message ||
            "Consent could not be processed. The request may have expired.",
        );
        return;
      }
      const url = resolveOAuthRedirect(res.data);
      if (url) {
        globalThis.location.href = url;
        return;
      }
      setError("The authorization server did not return a redirect.");
    } catch (error_) {
      setError(extractErrorMessage(error_, "Consent request failed."));
    } finally {
      setLoading(undefined);
    }
  };

  if (!isSigned || !clientId) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-1 text-center">
            <div className="mx-auto w-12 h-12 rounded-lg bg-surface-inset flex items-center justify-center mb-2">
              <AlertCircle className="h-6 w-6 text-destructive" />
            </div>
            <CardTitle as="h1" className="text-2xl font-bold">Invalid request</CardTitle>
            <CardDescription>
              This authorization request is missing required parameters. Start
              the connection again from your client application.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1 text-center">
          <div className="mx-auto w-12 h-12 rounded-lg bg-surface-inset flex items-center justify-center mb-2">
            <ShieldCheck className="h-6 w-6 text-primary" />
          </div>
          <CardTitle as="h1" className="text-2xl font-bold">Authorize access</CardTitle>
          <CardDescription>
            <span className="font-medium text-foreground">
              {clientName ?? clientId}
            </span>{" "}
            is requesting access to your Checkstack account.
            {clientName && (
              <span className="block pt-1 text-xs">
                Client ID: <code>{clientId}</code>
              </span>
            )}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {error && (
            <Alert variant="error">
              <AlertIcon>
                <AlertCircle className="h-4 w-4" />
              </AlertIcon>
              <AlertContent>
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </AlertContent>
            </Alert>
          )}

          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
              This application will be able to act on your behalf with the
              following scopes:
            </p>
            {scopes.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {scopes.map((s) => (
                  <Badge key={s} variant="secondary">
                    {s}
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground italic">
                No specific scopes requested.
              </p>
            )}
            <p className="text-xs text-muted-foreground pt-2">
              Access is always limited to what your own account already permits.
            </p>
          </div>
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
            disabled={loading !== undefined}
            onClick={() => submit(true)}
          >
            {loading === "accept" ? "Authorizing..." : "Allow"}
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
};
