---
"@checkstack/common": patch
"@checkstack/ui": patch
"@checkstack/test-utils-frontend": minor
---

The phone call channel shows the field for your number again. A setting whose value is tidied up after typing (`.transform()`) kept its label but lost its input. A form now says so when it cannot draw a setting, instead of leaving it out. `unsupportedFormFields` in the frontend test helpers lists the settings of a config schema that have no input.
