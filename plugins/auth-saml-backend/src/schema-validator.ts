import * as samlify from "samlify";
import { validate } from "@authenio/samlify-node-xmllint";

/**
 * samlify refuses to parse ANY login response until a schema validator is
 * registered (`SamlLib.isValidXml` rejects with "no validation function
 * found"). The validator registered here is a real one: it validates every
 * SAML document against the OASIS SAML 2.0 protocol and assertion schemas
 * (plus xmldsig and xmlenc) before samlify reads it.
 *
 * That is samlify's required defense against XML signature wrapping and
 * malformed-assertion attacks: a document with an unexpected element, a
 * duplicated `Signature` or a misplaced `Assertion` is rejected before any
 * signature or claim is evaluated. It sits on top of the checks
 * `parseLoginResponse` still enforces (signature against the identity
 * provider's certificate, issuer, audience, time conditions, destination) and
 * the XXE-safe XML parser samlify configures by default.
 *
 * The backing package, `@authenio/samlify-node-xmllint` (MIT), runs libxml2
 * compiled to JavaScript, so it needs no Java runtime or native binary.
 */
export function installSamlSchemaValidator(): void {
  samlify.setSchemaValidator({ validate });
}
