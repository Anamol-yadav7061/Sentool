# Contributing to SENTOOL

Contributions should preserve SENTOOL's local-first architecture, zero fake metrics policy, and non-destructive evidence guarantees.

## Development Workflow

1. Fork and create a focused branch.
2. Ensure changes run against Node.js 22+ and TypeScript without adding unnecessary heavy runtime dependencies.
3. Add or extend automated tests under `tests/*.test.ts` using isolated temporary `SENTOOL_DB_FILE` paths.
4. Run full verification before opening a PR:
   - `npm run lint` (`tsc --noEmit`)
   - `npm test` (`tsx --test tests/*.test.ts`)
   - `npm run build`

## Coding & Security Rules

- Route all outbound fetches and TLS probes through `assertSafeOutboundUrl()` / `safeFetch()`.
- Confine filesystem reads/writes inside `./data/*` via `resolveInsideDir()` and `sanitizeFilename()`.
- Preserve ingested evidence artifacts read-only (`setFileReadOnly()`).
- Append custody ledger events for evidence ingestion, analysis, verification, export, and deletion.
- Never introduce raw OS shell endpoints or `eval()`/`new Function()` execution in plugins.
- Never claim unverified cross-platform execution: report tested Linux behavior separately from architectural fallback profiles.
