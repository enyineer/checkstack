---
"@checkstack/frontend-api": major
"@checkstack/auth-frontend": major
"@checkstack/frontend": minor
---

A server that is away no longer looks like "signed out", and the app recovers by itself.

- While the session or the access rules cannot be loaded, the app keeps its loading frame. After five seconds it says "Checkstack cannot be reached. Trying again..." with "Try again now". It opens the page you were on as soon as the server is back. Only a real answer signs you out, and a read that is refused with a 401 makes the app check the session at once.
- Failed reads follow one policy: a 4xx is final, a server fault is asked once more, no answer twice. A section that is taken away and put back while its data fails no longer repeats the request many times a second.
- Pages that failed because the server was away load again on their own when it answers.
- A page whose code could not be fetched says that the server is away and loads by itself when it is back.
- The first request for the app's settings is repeated too, so a restart of the server no longer shows the setup screen for a wrong `BASE_URL`.
- The sign-in, sign-up and password pages show plain sentences instead of raw error text.

BREAKING CHANGES:

- `useAccessFactQuery` returns `{ data, isLoading, failure }` instead of the full query result. Read `failure` where you read `error`.
- `AuthApi.useSession` returns `failure` instead of `error`. Use `failure.error` and `failure.retry`.
- `RuntimeConfigContextValue.error` is only set for a wrong `BASE_URL`. A server that does not answer is `failure`.
