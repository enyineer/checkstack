---
"@checkstack/auth-frontend": minor
---

Signing in, signing up and the first setup work the same way on every card, and every card has a next step.

- After you create the first administrator, Checkstack signs you in and opens Home. The sign-in form no longer appears in between. If only the automatic sign-in fails, the page says that your account is ready and has a "Sign in" button.
- Wherever you choose a password (setup, sign up, reset, change, new user) you see the same list of rules, which ticks while you type.
- A refused sign-in is shown as an error ("Email or password is not right."), and a server that does not answer is no longer silent.
- When the sign-in methods or the sign-up options cannot be loaded, "Try again" loads them.
- Sign-up, reset and sign-in answers do not say whether an account exists. The error page shows no internal codes.
- A reset link's token leaves the address bar as soon as the page has read it. A link that was used in the meantime leads to a new one.
- "Change password" is a normal settings page. A wrong current password is shown at its field.
- The page that asks whether an app may connect says "Allow access?" and explains what to do when its link is incomplete.
