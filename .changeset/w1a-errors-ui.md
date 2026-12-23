---
"@checkstack/ui": major
---

One way to say that something could not be loaded, and one look of a page that is loading.

- `QueryErrorState` says what failed ("Could not load the systems.") and one plain sentence. The raw text is under "Details", for signed-in people only. A refusal (403) shows "Access denied" with the way back and no button that cannot help. The button is "Try again". `title` replaces the whole title.
- `ErrorDetailsProvider` and `useShowErrorDetails` decide who may read raw text. The default is nobody.
- `LoadingSkeleton` and `QueryBoundary kind="table | cards | detail | form"` bring the loading frame. After three seconds it says "Still loading...". `StillLoading` adds that line to a frame of your own.

BREAKING CHANGES:

- `ErrorState` is removed. Use `QueryErrorState` for a failed read and `EmptyState` for something that does not exist.
- The title of `QueryErrorState` gets "the" and a full stop: pass the bare name, for example `resource="systems"`.
- "Retry" is now "Try again". Update tests that look for the button by its name.
