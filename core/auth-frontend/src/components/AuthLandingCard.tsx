import React from "react";
import { CircleAlert } from "lucide-react";
import {
  Alert,
  AlertContent,
  AlertDescription,
  AlertIcon,
  Card,
  CardContent,
  CardFooter,
  cn,
  usePerformance,
} from "@checkstack/ui";
import { AuthCardHeader, type AuthCardHeaderProps } from "./AuthCardHeader";

/**
 * The shell of every page before the app (sign in, sign up, setup, reset,
 * consent): one flat opaque card at a fixed reading width, in the middle of the
 * screen.
 */
export const AuthLandingCard: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => (
  <div className="flex min-h-[80dvh] items-center justify-center">
    <Card className="relative w-full max-w-md overflow-hidden">{children}</Card>
  </div>
);

/** The card while the page reads what it needs. */
export const AuthCardLoading: React.FC = () => {
  const { isLowPower } = usePerformance();
  return (
    <AuthLandingCard>
      <CardContent className="space-y-4 pt-6" role="status" aria-label="Loading">
        {["h-4", "h-10", "h-10", "h-10"].map((height, row) => (
          <div
            key={row}
            className={cn("rounded bg-muted", height, !isLowPower && "animate-pulse")}
          />
        ))}
      </CardContent>
    </AuthLandingCard>
  );
};

export interface AuthMessageCardProps extends Omit<AuthCardHeaderProps, "className"> {
  /**
   * The next step: a button or a link. Required, because a card that only says
   * what is wrong leaves somebody stuck in front of the app.
   */
  action: React.ReactNode;
  /** A quieter second way on, under the first one. */
  secondaryAction?: React.ReactNode;
  children?: React.ReactNode;
}

/** A card that says one thing ("Check your email") and has a way on. */
export const AuthMessageCard: React.FC<AuthMessageCardProps> = ({
  action,
  secondaryAction,
  children,
  ...header
}) => (
  <AuthLandingCard>
    <AuthCardHeader {...header} />
    {children && <CardContent>{children}</CardContent>}
    <CardFooter className="flex flex-col gap-4">
      {action}
      {secondaryAction}
    </CardFooter>
  </AuthLandingCard>
);

/** Why the last try failed, above the fields of an auth card. */
export const AuthFailure: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <Alert tone="danger">
    <AlertIcon>
      <CircleAlert className="h-4 w-4" />
    </AlertIcon>
    <AlertContent>
      <AlertDescription>{children}</AlertDescription>
    </AlertContent>
  </Alert>
);
