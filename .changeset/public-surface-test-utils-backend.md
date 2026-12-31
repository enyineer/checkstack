---
"@checkstack/test-utils-backend": major
---

@checkstack/test-utils-backend exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `FakeAuth`, `FakeAuthOptions`, `IT_SERVICE_NAMES`, `RegistrationRecorder`, `createFakeAuth`, `createRecordingProxy`, `encodeRconPacket`, `fakeAuthFor`, `isItEnabled`, `isItServiceEnabled`, `isProtocolItEnabled`, `openExistingTestSchema`.
- Instead of `createFakeAuth` and `fakeAuthFor`, call your router with `userPrincipal` or start the plugin with `createTestPlugin`. Instead of `isItEnabled`, `isItServiceEnabled` and `isProtocolItEnabled`, use `describeIt`, `describeItService` and `describeItOptIn`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
