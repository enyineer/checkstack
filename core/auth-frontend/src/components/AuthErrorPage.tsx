import { Link, useSearchParams } from "react-router";
import { AlertCircle, Home, Info, LogIn } from "lucide-react";
import { AuthApi, authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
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
} from "@checkstack/ui";
import {
  CONNECT_HINT_TEXT,
  authErrorChrome,
  describeAuthError,
} from "./sign-in-methods.logic";
import { LinkByCodePanel } from "./LinkByCodePanel";
import {
  linkWaitingPage,
  pendingLinkPollInterval,
} from "./link-by-code.logic";

export const AuthErrorPage = () => {
  const [searchParams] = useSearchParams();
  const errorParam = searchParams.get("error");

  const errorView = describeAuthError({ error: errorParam ?? undefined });

  // The pending sign-in of this browser (link-flow cookie). Polled while it
  // waits, so a denial ("This wasn't me") replaces the waiting state.
  const authClient = usePluginClient(AuthApi);
  const pendingRead = authClient.getPendingLinkByCode.useGatedQuery(undefined, {
    enabled: errorView.linkPending,
    gcTime: 0,
    refetchInterval: (query) =>
      pendingLinkPollInterval({ pending: query.state.data }),
  });
  // No pending sign-in to offer (failed or not yet read) shows no link panel:
  // the page still explains the error and offers "Try again".
  const pending = readyData(pendingRead);
  const pendingLoading = pendingRead.state === "loading";
  const { view, chrome } = linkWaitingPage({
    view: errorView,
    chrome: authErrorChrome({ view: errorView }),
    pending,
  });

  return (
    <div className="min-h-[80dvh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="flex flex-col space-y-1 items-center">
          <CardTitle as="h1">{chrome.heading}</CardTitle>
          <CardDescription>{chrome.description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Alert variant={chrome.alertVariant}>
            <AlertIcon>
              {chrome.alertVariant === "info" ? (
                <Info className="h-4 w-4" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
            </AlertIcon>
            <AlertContent>
              <AlertTitle>{view.title}</AlertTitle>
              <AlertDescription>{view.message}</AlertDescription>
            </AlertContent>
          </Alert>
          {view.linkPending && !pendingLoading && (
            <LinkByCodePanel pending={pending} />
          )}
          {view.suggestConnect && (
            <p className="mt-4 text-sm text-muted-foreground">
              {CONNECT_HINT_TEXT}
            </p>
          )}
        </CardContent>
        <CardFooter className="flex gap-2 justify-center">
          <Link to={resolveRoute(authRoutes.routes.login)}>
            <Button variant="primary">
              <LogIn className="mr-2 h-4 w-4" />
              {view.suggestConnect ? "Sign in" : "Try again"}
            </Button>
          </Link>
          <Link to="/">
            <Button variant="secondary">
              <Home className="mr-2 h-4 w-4" />
              Go home
            </Button>
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
};
