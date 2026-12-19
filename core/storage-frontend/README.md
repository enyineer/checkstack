# Storage Frontend

Frontend plugin for Storage. Provides UI components and pages.

## Structure

- `src/index.tsx` - Plugin entry point
- `src/api.ts` - Contract-based API definition
- `src/components/` - React components

## Development

### Type Check

```bash
bun run typecheck
```

### Lint

```bash
bun run lint
```

## Testing

```bash
bun test
```

`src/gates.test.ts` pins which dev persona (`admin`, `editor`, `viewer`,
`guest`) may open each page, without a browser. The expectation lives in
`src/route-audiences.ts`; change it when you change a route's `gate`.

### Persona end-to-end tests

```bash
bun run dev          # in one terminal: the dev server (add --as viewer to start as a persona)
bun run test:e2e     # in another: Playwright, signed in as each persona
```

`e2e/personas.e2e.ts` signs the browser in as a persona through the real
dev-auth path (`test.use({ persona: "viewer" })`, `asPersona(...)` to switch
mid-test) and checks the same `route-audiences.ts` against the running app.
