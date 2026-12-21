/**
 * A Backstage entity reference (`component:default/checkout-api`) as the name
 * people know it (`checkout-api`). The full reference stays available as a
 * tooltip, never as the visible text.
 */
export function entityDisplayName({ entityRef }: { entityRef: string }): string {
  const slash = entityRef.lastIndexOf("/");
  return slash === -1 ? entityRef : entityRef.slice(slash + 1);
}

const ANNOTATION_LABELS: Record<string, string> = {
  "backstage.io/ldap-dn": "LDAP distinguished name",
  "backstage.io/ldap-uid": "LDAP user id",
  "backstage.io/objectGUID": "Active Directory object id",
  "backstage.io/oidc-sub": "OpenID Connect subject",
  "backstage.io/saml-subject": "SAML subject",
  "metadata.name": "Backstage user name",
};

/** A readable name for a Backstage user key, with the raw key in brackets. */
export function directoryKeyLabel({ key }: { key: string }): string {
  const label = ANNOTATION_LABELS[key];
  return label ? `${label} (${key})` : key;
}
