import { Link, useSearchParams } from "react-router";
import { AlertCircle, Home, Info, LogIn } from "lucide-react";
import { AuthApi, authRoutes, profileSettingsPage } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  Button,
  Card,
  CardContent,
  CardFooter,
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
  SettingsLink,
} from "@checkstack/ui";
import {
  authErrorChrome,
  describeAuthError,
} from "./sign-in-methods.logic";
import { LinkByCodePanel } from "./LinkByCodePanel";
import {
  linkWaitingPage,
  pendingLinkPollInterval,
} from "./link-by-code.logic";
import { AuthCardHeader } from "./AuthCardHeader";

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
    refetchInterval: (pending) => pendingLinkPollInterval({ pending }),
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
        <AuthCardHeader
          title={chrome.heading}
          {...(chrome.description ? { description: chrome.description } : {})}
        />
        <CardContent>
          <Alert tone={chrome.alertTone}>
            <AlertIcon>
              {chrome.alertTone === "info" ? (
                <Info className="h-4 w-4" />
              ) : (
                <AlertCircle className="h-4 w-4" />
              )}
            </AlertIcon>
            <AlertContent>
              {view.title !== chrome.heading && <AlertTitle>{view.title}</AlertTitle>}
              <AlertDescription>{view.message}</AlertDescription>
            </AlertContent>
          </Alert>
          {view.linkPending && !pendingLoading && (
            <LinkByCodePanel pending={pending} />
          )}
          {view.suggestConnect && (
            <p className="mt-4 text-sm text-muted-foreground">
              Sign in with the method you already use, then connect this one in{" "}
              <SettingsLink page={profileSettingsPage} section="sign-in-methods" />.
            </p>
          )}
        </CardContent>
        <CardFooter className="flex gap-2 justify-center">
          <Button variant="primary" asChild>
            <Link to={resolveRoute(authRoutes.routes.login)}>
              <LogIn className="mr-2 h-4 w-4" />
              {view.suggestConnect ? "Sign in" : "Try again"}
            </Link>
          </Button>
          <Button variant="secondary" asChild>
            <Link to="/">
              <Home className="mr-2 h-4 w-4" />
              Go home
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </div>
  );
};
