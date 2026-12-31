import type { LucideIconName } from "./icons";

/**
 * Icon names lucide-react renamed after 1.33.0, mapped to their current name.
 * Stored and authored names (alert types, GitOps files, external plugins) may
 * still use an old name; `resolveIconName` maps it so the icon keeps
 * rendering. Generated from the lucide alias exports; do not edit by hand.
 */
export const legacyLucideIconNames: Readonly<Record<string, LucideIconName>> = {
  Accessibility: "PersonWheelchairMobility",
  Album: "SquareBookmark",
  ArchiveRestore: "ArchiveArrowUp",
  BadgeAlert: "BadgeExclamationPoint",
  BatteryWarning: "BatteryExclamationPoint",
  Bike: "PersonCycling",
  Bold: "LetterB",
  BookAlert: "BookExclamationPoint",
  BookMarked: "BookBookmark",
  Building2: "BuildingComplex",
  CircleAlert: "CircleExclamationPoint",
  CircleArrowOutDownLeft: "CircleArrowDownLeftExit",
  CircleArrowOutDownRight: "CircleArrowDownRightExit",
  CircleArrowOutUpLeft: "CircleArrowUpLeftExit",
  CircleArrowOutUpRight: "CircleArrowUpRightExit",
  CircleParking: "CircleLetterP",
  CircleParkingOff: "CircleLetterPOff",
  ClockAlert: "ClockExclamationPoint",
  CloudAlert: "CloudExclamationPoint",
  Copyright: "CircleLetterC",
  FlipHorizontal2: "CaretsToAxisDashedHorizontal",
  FlipVertical2: "CaretsToAxisDashedVertical",
  FoldHorizontal: "ArrowsToAxisDashedVertical",
  FoldVertical: "ArrowsToAxisDashedHorizontal",
  Heading: "LetterH",
  Link2: "LinkHorizontal",
  Link2Off: "LinkHorizontalOff",
  MailWarning: "MailExclamationPoint",
  MessageCircleWarning: "MessageCircleExclamationPoint",
  MessageSquareWarning: "MessageSquareExclamationPoint",
  Music: "EighthNotes",
  Music2: "EighthNote",
  Music3: "HalfNote",
  Music4: "SixteenthNotes",
  Navigation2: "NavigationVertical",
  Navigation2Off: "NavigationVerticalOff",
  OctagonAlert: "OctagonExclamationPoint",
  PersonStanding: "PersonArmsSpread",
  SearchAlert: "SearchExclamationPoint",
  ShieldAlert: "ShieldExclamationPoint",
  SquareArrowOutDownLeft: "SquareArrowDownLeftExit",
  SquareArrowOutDownRight: "SquareArrowDownRightExit",
  SquareArrowOutUpLeft: "SquareArrowUpLeftExit",
  SquareArrowOutUpRight: "SquareArrowUpRightExit",
  SquareCenterlineDashedHorizontal: "SquareAxisDashedVertical",
  SquareCenterlineDashedVertical: "SquareAxisDashedHorizontal",
  SquareM: "SquareLetterM",
  SquareParking: "SquareLetterP",
  SquareParkingOff: "SquareLetterPOff",
  SquareSplitHorizontal: "SquareAxisVertical",
  SquareSplitVertical: "SquareAxisHorizontal",
  Trash2: "Trash",
  TriangleAlert: "TriangleExclamationPoint",
  UnfoldHorizontal: "ArrowsFromAxisDashedVertical",
  UnfoldVertical: "ArrowsFromAxisDashedHorizontal",
  Unlink: "LinkBroken",
  Unlink2: "LinkHorizontalBroken",
};

/** Map a possibly-legacy lucide icon name to its current name. */
export function resolveIconName(name: string): string {
  return legacyLucideIconNames[name] ?? name;
}
