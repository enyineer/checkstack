import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "../utils";
import { usePerformance } from "./PerformanceProvider";

interface LoadingSpinnerProps extends React.HTMLAttributes<HTMLDivElement> {
  size?: "sm" | "md" | "lg";
}

const sizeClasses = {
  sm: "w-4 h-4",
  md: "w-8 h-8",
  lg: "w-12 h-12",
} as const;

/**
 * A centered full-block loader. Porcelain draws it with the same open-ring
 * icon as the inline `Spinner` (no filled circle); the spin is dropped when
 * `isLowPower` is true. Screen readers hear "Loading".
 */
export const LoadingSpinner: React.FC<LoadingSpinnerProps> = ({
  size = "md",
  className,
  ...props
}) => {
  const { isLowPower } = usePerformance();

  return (
    <div role="status" aria-label="Loading" className={cn("flex justify-center py-12", className)} {...props}>
      <Loader2
        aria-hidden
        className={cn(
          "text-muted-foreground",
          !isLowPower && "animate-spin",
          sizeClasses[size],
        )}
      />
    </div>
  );
};
