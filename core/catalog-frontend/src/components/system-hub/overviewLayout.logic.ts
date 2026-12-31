/**
 * The Overview cards that span both columns: the wide ones, and a half card
 * that would stand alone on its row. Only cards that rendered something count.
 * PURE.
 */
export function fullWidthCards({
  cards,
  rendered,
}: {
  cards: readonly { id: string; width: "full" | "half" }[];
  rendered: ReadonlySet<string>;
}): ReadonlySet<string> {
  const full = new Set<string>();
  let waiting: string | undefined;
  const closeRow = () => {
    if (waiting !== undefined) full.add(waiting);
    waiting = undefined;
  };
  for (const card of cards) {
    if (card.width === "full") {
      full.add(card.id);
      if (rendered.has(card.id)) closeRow();
    } else if (rendered.has(card.id)) {
      waiting = waiting === undefined ? card.id : undefined;
    }
  }
  closeRow();
  return full;
}
