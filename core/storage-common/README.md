# Storage Common

Common package for the Storage plugin. Contains shared
contracts, types, and access rules.

## Structure

- `src/access.ts` - Access rule definitions
- `src/schemas.ts` - Zod schemas and type definitions
- `src/rpc-contract.ts` - oRPC contract definition
- `src/index.ts` - Barrel exports

## Usage

This package is consumed by both:

- `@checkstack/storage-backend` - Implements the contract
- `@checkstack/storage-frontend` - Consumes the contract

## Development

```bash
# Type check
bun run typecheck

# Lint
bun run lint
```
