# Voice Common

Common package for the Voice plugin. Contains shared
contracts, types, and access rules.

## Structure

- `src/access.ts` - Access rule definitions
- `src/schemas.ts` - Zod schemas and type definitions
- `src/rpc-contract.ts` - oRPC contract definition
- `src/index.ts` - Barrel exports

## Usage

This package is consumed by both:

- `@checkstack/voice-backend` - Implements the contract
- `@checkstack/voice-frontend` - Consumes the contract

## Development

```bash
# Type check
bun run typecheck

# Lint
bun run lint
```
