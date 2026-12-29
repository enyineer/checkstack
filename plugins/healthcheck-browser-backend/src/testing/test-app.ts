/**
 * A small web app the browser check tests drive: a login form, a dashboard with
 * content that appears after a delay, redirects, a slow page, a page that
 * echoes what was typed (to prove screenshots mask secrets) and a WebSocket
 * echo. Plain Bun, no dependencies.
 */

export interface TestApp {
  port: number;
  url: string;
  /** The paths requested so far. */
  requests(): string[];
  stop(): void;
}

const LOGIN_EMAIL = "monitor@example.com";
export const TEST_APP_PASSWORD = "correct horse battery staple";
export const TEST_APP_EMAIL = LOGIN_EMAIL;

function page({ title, body }: { title: string; body: string }): Response {
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head><body>${body}</body></html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

const LOGIN = page({
  title: "Sign in - test app",
  body: `
<h1>Sign in</h1>
<form id="f">
  <label for="email">Email address</label>
  <input id="email" name="email" type="email" data-testid="email" />
  <label for="password">Password</label>
  <input id="password" name="password" type="password" />
  <button type="submit">Sign in</button>
  <p id="error" role="alert" hidden>Wrong email or password</p>
</form>
<script>
document.getElementById('f').addEventListener('submit', async (event) => {
  event.preventDefault();
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: email.value, password: password.value }),
  });
  if (res.ok) location.href = '/dashboard';
  else document.getElementById('error').hidden = false;
});
</script>`,
});

const DASHBOARD = page({
  title: "Dashboard - test app",
  body: `
<h1>Welcome back, Monitor</h1>
<p id="loading">Loading orders...</p>
<ul id="orders" hidden></ul>
<button id="more" hidden>Load more</button>
<script>
setTimeout(() => {
  document.getElementById('loading').hidden = true;
  const list = document.getElementById('orders');
  for (const n of [1001, 1002, 1003]) {
    const li = document.createElement('li');
    li.textContent = 'Order #' + n;
    list.append(li);
  }
  list.hidden = false;
  document.getElementById('more').hidden = false;
}, 400);
</script>`,
});

/** Start the test app on a random port (all interfaces, so a sandbox can reach it). */
export function startTestApp({
  hostname = "127.0.0.1",
}: { hostname?: string } = {}): TestApp {
  const requested: string[] = [];
  const server = Bun.serve({
    port: 0,
    hostname,
    async fetch(request, serverRef) {
      const url = new URL(request.url);
      requested.push(url.pathname);
      switch (url.pathname) {
        case "/": {
          return page({
            title: "Test app",
            body: '<h1>Test app</h1><a href="/login">Sign in</a> <a href="/dashboard">Dashboard</a>',
          });
        }
        case "/login": {
          return LOGIN.clone();
        }
        case "/dashboard": {
          return DASHBOARD.clone();
        }
        case "/api/login": {
          const body = (await request.json()) as { email?: string; password?: string };
          return body.email === LOGIN_EMAIL && body.password === TEST_APP_PASSWORD
            ? Response.json({ ok: true })
            : Response.json({ ok: false }, { status: 401 });
        }
        case "/redirect": {
          return Response.redirect(url.searchParams.get("to") ?? "/", 302);
        }
        case "/link": {
          return page({
            title: "Link",
            body: `<a target="${url.searchParams.get("target")}" href="${url.searchParams.get("to")}">Leave</a>`,
          });
        }
        case "/frame": {
          return page({
            title: "Frame",
            body: `<iframe src="${url.searchParams.get("to")}"></iframe><div>ready</div>`,
          });
        }
        case "/slow": {
          await Bun.sleep(Number(url.searchParams.get("ms") ?? "1500"));
          return page({ title: "Slow", body: "<h1>Slow page</h1>" });
        }
        case "/echo": {
          // Echoes what was typed, so a screenshot would show a secret.
          return page({
            title: "Echo",
            body: `<input id="field" aria-label="Secret field" type="text" /><div id="mirror"></div>
<script>field.addEventListener('input', () => { mirror.textContent = field.value; });</script>`,
          });
        }
        case "/notfound": {
          return new Response("Not here", { status: 404, headers: { "content-type": "text/html" } });
        }
        case "/console-error": {
          return page({
            title: "Errors",
            body: "<h1>Errors</h1><script>console.error('boom'); fetch('/missing.json');</script>",
          });
        }
        case "/ws": {
          if (serverRef.upgrade(request)) return undefined as unknown as Response;
          return new Response("expected a WebSocket", { status: 426 });
        }
        case "/ws-page": {
          const target = url.searchParams.get("to") ?? `ws://${url.host}/ws`;
          return page({
            title: "WebSocket",
            body: `<h1>WebSocket</h1><div id="state">connecting</div>
<script>
const ws = new WebSocket(${JSON.stringify(target)});
ws.onopen = () => { state.textContent = 'open'; };
ws.onerror = () => { state.textContent = 'error'; };
ws.onclose = () => { if (state.textContent !== 'open') state.textContent = 'closed'; };
</script>`,
          });
        }
        case "/third-party": {
          const tracker = url.searchParams.get("tracker") ?? "";
          return page({
            title: "Third party",
            body: `<h1>Third party</h1><img alt="pixel" src="${tracker}/pixel.png" /><div id="ok">ready</div>`,
          });
        }
        default: {
          return new Response("Not found", { status: 404 });
        }
      }
    },
    websocket: {
      message(socket, message) {
        socket.send(message);
      },
    },
  });
  const port = server.port ?? 0;
  return {
    port,
    url: `http://${hostname === "0.0.0.0" ? "127.0.0.1" : hostname}:${port}`,
    requests: () => [...requested],
    stop: () => void server.stop(true),
  };
}
