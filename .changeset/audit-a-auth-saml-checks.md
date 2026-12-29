---
"@checkstack/auth-saml-backend": minor
---

SAML sign-in now accepts only assertions issued for this Checkstack.

- The audience of the assertion must be your **SP Entity ID**, and its recipient must be the ACS URL shown on the setup page. If your identity provider is set up with a different audience or reply URL, sign-ins are refused until you correct it there; the message says so and the backend log names the value that did not match.
- An assertion without an authentication statement can be used only once, like every other assertion.
- An unusable answer from the metadata URL (a maintenance page, for example) is no longer kept for an hour, and saving the method reads the metadata again.
