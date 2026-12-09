/**
 * Whether one of the badge provider's bulk queries should fire: there is
 * something to look up AND the caller is allowed the procedure's rule. A
 * disabled query never fetches, so a role without the rule gets no
 * guaranteed-403 call; its badge is just absent.
 */
export function badgeQueryEnabled({
  hasSystems,
  allowed,
}: {
  hasSystems: boolean;
  allowed: boolean;
}): boolean {
  return hasSystems && allowed;
}
