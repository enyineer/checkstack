import React from "react";
import { IaNodes, type IaNodeId } from "@checkstack/common";

// Level-1 icons from the Porcelain mockups (24px grid, 1.5px stroke, square
// caps). Only level-1 entries carry icons.
const PATHS: Partial<Record<IaNodeId, string>> = {
  [IaNodes.home]: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  [IaNodes.systems]: "M4 5h16v5H4zM4 14h16v5H4z",
  [IaNodes.monitors]: "M3 12h4l3-7 4 14 3-7h4",
  [IaNodes.problems]: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8v5M12 16v1",
  [IaNodes.incidents]: "M12 3l9 16H3zM12 10v4",
  [IaNodes.explore]: "M4 20V10M10 20V4M16 20v-7M21 20H3",
  [IaNodes.automations]: "M13 3L5 14h6l-1 7 8-11h-6z",
};

/** The icon of a level-1 IA node (Settings is a gear). */
export function IaNodeIcon({
  node,
  className,
}: {
  node: IaNodeId;
  className?: string;
}): React.ReactElement {
  const path = PATHS[node];
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      className={className}
    >
      {path === undefined ? (
        <>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" />
        </>
      ) : (
        <path d={path} />
      )}
    </svg>
  );
}
