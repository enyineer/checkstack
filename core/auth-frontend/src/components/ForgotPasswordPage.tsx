import React, { useState } from "react";
import { Link } from "react-router";
import { CircleCheck, Mail } from "lucide-react";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  BackLink,
  Button,
  CardContent,
  CardFooter,
  FormRow,
  Input,
  useFormErrors,
} from "@checkstack/ui";
import { getAuthClientLazy } from "../lib/auth-client";
import { AuthCardHeader } from "./AuthCardHeader";
import { AuthFailure, AuthLandingCard, AuthMessageCard } from "./AuthLandingCard";
import { resetRequestFailureText } from "./auth-failure.logic";

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [failure, setFailure] = useState<string>();
  const authClient = getAuthClientLazy();

  const formErrors = useFormErrors();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFailure(undefined);
    // The same answer for every address, so nobody learns whether an account
    // exists. Only a request that reached nobody is reported.
    let error: unknown;
    try {
      const response = await authClient.requestPasswordReset({
        email,
        redirectTo: resolveRoute(authRoutes.routes.resetPassword),
      });
      error = response.error ?? undefined;
    } catch (error_) {
      error = error_;
    }
    const reason = error === undefined ? undefined : resetRequestFailureText({ error });
    setLoading(false);
    setFailure(reason);
    setSubmitted(reason === undefined);
  };

  const backToSignIn = (
    <BackLink asChild className="self-center">
      <Link to={resolveRoute(authRoutes.routes.login)}>Back to sign in</Link>
    </BackLink>
  );

  if (submitted) {
    return (
      <AuthMessageCard
        icon={<CircleCheck className="h-5 w-5 text-success" />}
        title="Check your email"
        description={
          <>
            If an account exists for <strong>{email}</strong>, you will receive
            a link to reset its password shortly.
          </>
        }
        action={
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => setSubmitted(false)}
          >
            Try another email
          </Button>
        }
        secondaryAction={backToSignIn}
      >
        <p className="text-center text-sm text-muted-foreground">
          Nothing arrived? Check your spam folder and the address you entered,
          or ask an administrator for help.
        </p>
      </AuthMessageCard>
    );
  }

  return (
    <AuthLandingCard>
      <AuthCardHeader
        title="Forgot password"
        description="Enter your email address to get a link that resets your password."
      />
      <form {...formErrors.formProps({ onSubmit: (e) => void handleSubmit(e) })}>
        <CardContent className="grid gap-4">
          {failure && <AuthFailure>{failure}</AuthFailure>}
          <FormRow label="Email" htmlFor="email" error={formErrors.errorOf("email")}>
            <Input
              leadingIcon={<Mail />}
              id="email"
              type="email"
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </FormRow>
        </CardContent>
        <CardFooter className="flex flex-col gap-4">
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Sending..." : "Send reset link"}
          </Button>
          {backToSignIn}
        </CardFooter>
      </form>
    </AuthLandingCard>
  );
};
