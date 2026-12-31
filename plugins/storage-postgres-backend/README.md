# StoragePostgres Backend

Backend plugin for StoragePostgres. Implements the oRPC contract with database persistence.

## Structure

- `src/index.ts` - Plugin entry point
- `src/router.ts` - oRPC router implementation
- `src/service.ts` - Business logic layer
- `src/schema.ts` - Drizzle database schema
- `drizzle/` - Database migrations (generated, append-only)

## Development

### Generate Migration

After modifying `src/schema.ts`:

```bash
bun run generate
```

The shared `checkstack-migrate-generate` config reads `src/schema.ts` and writes to `drizzle/`. The platform applies pending migrations when the plugin loads; never edit a migration that already exists, add a new one.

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
