import React, { useState } from "react";
import { Link } from "react-router";
import { Mail, ArrowLeft, CheckCircle } from "lucide-react";
import { authRoutes } from "@checkstack/auth-common";
import { resolveRoute } from "@checkstack/common";
import {
  Button,
  Input,
  Label,
  Card,
  CardContent,
  CardFooter,
} from "@checkstack/ui";
import { getAuthClientLazy } from "../lib/auth-client";
import { AuthCardHeader } from "./AuthCardHeader";

export const ForgotPasswordPage = () => {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const authClient = getAuthClientLazy();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      // Always show success message to prevent user enumeration
      await authClient.requestPasswordReset({
        email,
        redirectTo: "/auth/reset-password",
      });
    } catch {
      // Silently handle errors to prevent timing attacks
    } finally {
      setLoading(false);
      setSubmitted(true);
    }
  };

  if (submitted) {
    return (
      <div className="min-h-[80dvh] flex items-center justify-center">
        <Card className="w-full max-w-md">
          <AuthCardHeader
            icon={<CheckCircle className="h-5 w-5 text-primary" />}
            title="Check your email"
            description={
              <>
                If an account exists for <strong>{email}</strong>, you will
                receive a password reset link shortly.
              </>
            }
          />
          <CardContent className="text-center text-sm text-muted-foreground">
            <p>
              Didn't receive an email? Check your spam folder or make sure you
              entered the correct email address.
            </p>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => setSubmitted(false)}
            >
              Try another email
            </Button>
            <Link
              to={resolveRoute(authRoutes.routes.login)}
              className="text-sm text-primary hover:underline flex items-center justify-center gap-1"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to sign in
            </Link>
          </CardFooter>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-[80dvh] flex items-center justify-center">
      <Card className="w-full max-w-md">
        <AuthCardHeader
          title="Forgot password"
          description="Enter your email address and we'll send you a link to reset your password."
        />
        <form onSubmit={handleSubmit}>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  id="email"
                  type="email"
                  placeholder="Enter your email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10"
                  required
                  autoFocus
                />
              </div>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? "Sending..." : "Send reset link"}
            </Button>
            <Link
              to={resolveRoute(authRoutes.routes.login)}
              className="text-sm text-primary hover:underline flex items-center justify-center gap-1"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to sign in
            </Link>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
};
