import { Link, useSearchParams } from "react-router";
import { AlertCircle, Home, LogIn } from "lucide-react";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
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
import { CONNECT_HINT_TEXT, describeAuthError } from "./sign-in-methods.logic";
import { LinkByCodePanel } from "./LinkByCodePanel";

export const AuthErrorPage = () => {
  const [searchParams] = useSearchParams();
  const errorParam = searchParams.get("error");

  const view = describeAuthError({ error: errorParam ?? undefined });

  return (
    <div className="min-h-[80vh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <CardHeader className="flex flex-col space-y-1 items-center">
          <CardTitle>Authentication error</CardTitle>
          <CardDescription>
            We encountered a problem during sign-in
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Alert variant="error">
            <AlertIcon>
              <AlertCircle className="h-4 w-4" />
            </AlertIcon>
            <AlertContent>
              <AlertTitle>{view.title}</AlertTitle>
              <AlertDescription>{view.message}</AlertDescription>
            </AlertContent>
          </Alert>
          {view.linkPending && <LinkByCodePanel />}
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
            <Button variant="outline">
              <Home className="mr-2 h-4 w-4" />
              Go home
            </Button>
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
};
