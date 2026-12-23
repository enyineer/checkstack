import {
  Alert,
  AlertIcon,
  AlertContent,
  AlertTitle,
  AlertDescription,
} from "./Alert";
import { AlertTriangle } from "lucide-react";

export interface InstanceScopeBannerProps {
  /**
   * What the numbers cover: this server (`"instance"`) or all of them
   * (`"cluster"`). Leave it out while it is not known yet.
   */
  scope: "instance" | "cluster" | undefined;
  /** What the servers would share, as it reads in a sentence: "queue", "cache". */
  subject: string;
}

/**
 * Says that the numbers below come from one server, and what to do about it.
 * Shown when the queue or the cache lives in the memory of a server. Nothing is
 * shown when all servers share one, or while that is not known yet.
 */
export const InstanceScopeBanner = ({
  scope,
  subject,
}: InstanceScopeBannerProps) => {
  if (scope !== "instance") return null;
  return (
    <Alert variant="warning">
      <AlertIcon>
        <AlertTriangle className="h-4 w-4" />
      </AlertIcon>
      <AlertContent>
        <AlertTitle>These numbers are from one server</AlertTitle>
        <AlertDescription>
          If you run several, reloading may show another server&apos;s numbers.
          Choose Redis so all of them share one {subject}.
        </AlertDescription>
      </AlertContent>
    </Alert>
  );
};
