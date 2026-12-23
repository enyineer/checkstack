import React, { useEffect } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from "lucide-react";
import { cn } from "../utils";
import { IconButton } from "./IconButton";
import { usePerformance } from "./PerformanceProvider";

const toastVariants = cva(
  "relative flex items-start gap-3 w-full sm:max-w-md rounded-lg p-4 transition-all",
  {
    variants: {
      variant: {
        // Porcelain: every toast is the same floating surface; the icon
        // carries the status colour. No coloured fills, glows or stripes.
        default: "bg-card border border-border text-card-foreground shadow-float",
        success: "bg-card border border-border text-card-foreground shadow-float",
        error: "bg-card border border-status-down text-card-foreground shadow-float",
        warning: "bg-card border border-border text-card-foreground shadow-float",
        info: "bg-card border border-border text-card-foreground shadow-float",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

const iconMap = {
  default: Info,
  success: CheckCircle,
  error: AlertCircle,
  warning: AlertTriangle,
  info: Info,
};

const iconColorMap = {
  default: "text-muted-foreground",
  success: "text-status-up-text",
  error: "text-status-down-text",
  warning: "text-status-degraded-text",
  info: "text-muted-foreground",
};

export interface ToastProps extends VariantProps<typeof toastVariants> {
  id: string;
  message: string;
  duration?: number;
  onDismiss: (id: string) => void;
}

export const Toast: React.FC<ToastProps> = ({
  id,
  message,
  variant = "default",
  duration = 4000,
  onDismiss,
}) => {
  const { isLowPower } = usePerformance();
  const Icon = iconMap[variant || "default"];
  const iconColor = iconColorMap[variant || "default"];
  const [isHovered, setIsHovered] = React.useState(false);
  const [remainingTime, setRemainingTime] = React.useState(duration);
  const startTimeRef = React.useRef<number>(Date.now());

  useEffect(() => {
    if (duration <= 0) return;

    // Reset when duration changes
    setRemainingTime(duration);
    startTimeRef.current = Date.now();
  }, [duration]);

  useEffect(() => {
    if (duration <= 0 || remainingTime <= 0) return;

    // If hovered, don't set a timer
    if (isHovered) return;

    const timer = setTimeout(() => {
      onDismiss(id);
    }, remainingTime);

    // Update start time when timer starts
    startTimeRef.current = Date.now();

    return () => {
      clearTimeout(timer);
      // Calculate how much time has elapsed
      const elapsed = Date.now() - startTimeRef.current;
      setRemainingTime((prev) => Math.max(0, prev - elapsed));
    };
  }, [id, remainingTime, isHovered, onDismiss, duration]);

  const handleMouseEnter = () => setIsHovered(true);
  const handleMouseLeave = () => setIsHovered(false);

  return (
    <div
      className={cn(
        toastVariants({ variant }),
        !isLowPower && "animate-in slide-in-from-right fade-in duration-200 cursor-default"
      )}
      role="alert"
      aria-live="polite"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <Icon className={cn("h-5 w-5 flex-shrink-0", iconColor)} />
      {/* `min-w-0` + `anywhere`: a long address wraps instead of pushing the
          close button off the card. */}
      <p className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">{message}</p>
      <IconButton
        label="Dismiss notification"
        icon={<X aria-hidden />}
        size="sm"
        className="-mr-1 -mt-0.5"
        onClick={() => onDismiss(id)}
      />
    </div>
  );
};
