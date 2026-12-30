---
"@checkstack/ui": minor
"@checkstack/frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/ai-backend": patch
---

Following a link in the notification bell now closes it. On a phone the bell covers the whole screen, so the page changed behind it and you could not tell that you had moved.

The same fix applies to every dialog, sheet, popover and menu: when the app goes to another page (a link, a button, the browser's Back), an open overlay closes. It also closes when you tap a link to the page you are already on. Filters and tabs inside it, links that open a new tab and external links leave it open. `Dialog`, `Sheet` and `Popover` take `closeOnNavigate={false}` for the rare overlay whose open state is part of the address.

The developer docs describe the behavior, and the assistant's docs index reflects it.
