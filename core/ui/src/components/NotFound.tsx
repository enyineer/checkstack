import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router";
import { ArrowLeft, BookOpen, Command, Search } from "lucide-react";
import { APP_DOC_SLUGS, docsPath } from "@checkstack/common";
import { useFindabilityPageEvent } from "@checkstack/frontend-api";
import { cn, focusRing, touchTarget } from "../utils";
import { usePerformance } from "./PerformanceProvider";
import { AppMark } from "./AppMark";

/**
 * Open the global command palette by re-dispatching the keyboard shortcut its
 * global listener already handles (⌘K / Ctrl+K). The palette lives in a more
 * specific plugin (`command-frontend`), so this foundation component must not
 * import it directly — synthesising the shortcut keeps the dependency direction
 * intact while reusing the existing trigger.
 */
function openCommandPalette(): void {
  document.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "k",
      metaKey: true,
      ctrlKey: true,
      bubbles: true,
    }),
  );
}

/** Rotating tech-insider quips shown on the 404 page. */
const NOT_FOUND_QUIPS = [
  // DevOps / infra humor
  "Looks like this route didn't pass the health check.",
  "This endpoint has an uptime of exactly 0%.",
  "We checked the stack. This page isn't in it.",
  "Our monitoring confirms: this page is down. Permanently.",
  "This page was last seen in a git stash from 2019.",
  String.raw`Incident report: page not found. Severity: ¯\_(ツ)_/¯`,
  "DNS resolved. TCP connected. Page? Gone.",
  "kubectl get page - error: resource not found.",
  "This page is in a pending state. It may never resolve.",
  "The deployment was successful. The page was not.",
  "This route has been deprecated without notice.",
  "Alert triggered: page_exists = false.",
  // Programming jokes
  "The page you're looking for is in another castle.",
  "404: The page was found, then garbage collected.",
  "Segfault at 0x00000404.",
  "The page exists in the dev environment, we promise.",
  "Works on my machine ™",
  "Have you tried turning the URL off and on again?",
  "This page is not a bug, it's an undocumented feature.",
  "Error 404: Coffee not found. Page also missing.",
  "git log --all --oneline | grep 'this page' → no results.",
  // Pop culture references
  "These aren't the pages you're looking for. - Obi-Wan Kenobi",
  "I am inevitable. This page is not. - Thanos",
  "One does not simply navigate to a page that doesn't exist.",
  "In case I don't see ya: good afternoon, good evening, and good 404.",
  "It's a feature, not a bug. - Every PM ever",
  "Ah yes, the 404. The page that lived… briefly.",
  "I've seen things you people wouldn't believe. But not this page.",
  "To 404, or not to 404. That is the question.",
  "Houston, we have a 404.",
] as const;

export const NotFound: React.FC<{
  message?: string;
  /**
   * What was not found ("System", "Incident"): the heading reads "System not
   * found" and the random quip is dropped (a joke next to a missing record
   * reads as flippant). Omit for the generic "Page not found".
   */
  subject?: string;
  className?: string;
}> = ({ message, subject, className }) => {
  const { isLowPower } = usePerformance();
  const navigate = useNavigate();
  const [hasFallen, setHasFallen] = useState(false);
  // Counted as a dead end when an admin turned findability telemetry on.
  useFindabilityPageEvent("page.notFound");

  const quip = useMemo(
    () =>
      message ??
      (subject
        ? undefined
        : NOT_FOUND_QUIPS[Math.floor(Math.random() * NOT_FOUND_QUIPS.length)]),
    [message, subject],
  );

  const isMac = useMemo(
    () =>
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad/.test(navigator.userAgent),
    [],
  );

  useEffect(() => {
    if (isLowPower) return;
    const timer = setTimeout(() => setHasFallen(true), 1800);
    return () => clearTimeout(timer);
  }, [isLowPower]);

  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center min-h-[60dvh] p-8 select-none overflow-hidden",
        className,
      )}
    >
      {/* Physics keyframes for the falling "4" */}
      {!isLowPower && (
        <style>{`
          @keyframes wobble-fall {
            0%   { transform: rotate(0deg) translateY(0); }
            15%  { transform: rotate(-2deg) translateY(0); }
            30%  { transform: rotate(3deg) translateY(0); }
            42%  { transform: rotate(6deg) translateY(2px); }
            65%  { transform: rotate(55deg) translateY(30px); }
            78%  { transform: rotate(80deg) translateY(50px); }
            86%  { transform: rotate(72deg) translateY(45px); }
            93%  { transform: rotate(78deg) translateY(52px); }
            100% { transform: rotate(76deg) translateY(50px); opacity: 0.25; }
          }
        `}</style>
      )}

      {/* 404 display */}
      <div className="relative mb-8">
        <div className="relative grid grid-cols-[1fr_auto_1fr] items-center">
          <span className="text-center font-mono text-[8rem] md:text-[12rem] font-bold leading-none tabular-nums text-muted-foreground/50">
            4
          </span>
          {/* The Checkstack mark as the "0" */}
          <div className="flex items-center justify-center w-24 h-24 md:w-36 md:h-36 mx-2 md:mx-4">
            <AppMark size={144} className="h-full w-full" />
          </div>
          <span
            className="text-center font-mono text-[8rem] md:text-[12rem] font-bold leading-none tabular-nums text-muted-foreground/50"
            style={
              !isLowPower && hasFallen
                ? {
                    animation:
                      "wobble-fall 1.4s cubic-bezier(0.25, 0.46, 0.45, 0.94) forwards",
                    transformOrigin: "bottom left",
                  }
                : undefined
            }
          >
            4
          </span>
        </div>
      </div>

      {/* Text content */}
      <div className="text-center space-y-3 max-w-md">
        <h1 className="text-xl md:text-2xl font-semibold text-foreground">
          {subject ? `${subject} not found` : "Page not found"}
        </h1>
        {quip && (
          <p className="text-sm md:text-base text-muted-foreground leading-relaxed">
            {quip}
          </p>
        )}
      </div>

      {/* Actions */}
      <div className="mt-8 flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={() => navigate("/")}
          className={cn(
            touchTarget, "inline-flex h-8 items-center gap-2 px-3 rounded text-sm font-medium cursor-pointer",
            "bg-primary text-primary-foreground hover:bg-primary/90",
            focusRing,
            !isLowPower && "transition-colors duration-200",
          )}
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </button>

        {/* Secondary recovery actions */}
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={openCommandPalette}
            className={cn(
              touchTarget, "inline-flex h-8 items-center gap-2 px-3 rounded text-sm font-medium cursor-pointer",
              "bg-card text-foreground border border-border-strong",
              "hover:bg-hover",
              !isLowPower && "transition-colors duration-200",
            )}
          >
            <Search className="w-4 h-4" />
            Search
            <kbd
              className={cn(
                "ml-1 hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded",
                "bg-background/50 border border-border/50",
                "text-xs font-mono",
              )}
            >
              {isMac ? (
                <>
                  <Command className="w-3 h-3" />
                  <span>K</span>
                </>
              ) : (
                <span>Ctrl+K</span>
              )}
            </kbd>
          </button>

          <a
            href={docsPath({ slug: APP_DOC_SLUGS.userGuideHome })}
            className={cn(
              touchTarget, "inline-flex h-8 items-center gap-2 px-3 rounded text-sm font-medium",
              "bg-card text-foreground border border-border-strong",
              "hover:bg-hover",
              !isLowPower && "transition-colors duration-200",
            )}
          >
            <BookOpen className="w-4 h-4" />
            Browse docs
          </a>
        </div>
      </div>
    </div>
  );
};
