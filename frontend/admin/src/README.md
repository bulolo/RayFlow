# Frontend Architecture

## Layering

- `app/`: route entry, layout, page-level composition only
- `features/`: business modules grouped by domain, owning feature UI and local logic
- `components/`: shared presentational building blocks
- `shared/`: cross-feature infrastructure such as API, auth utilities, tenant persistence
- `stores/`: global client state with clear ownership boundaries
- `lib/`: generated SDK, app utilities, and narrow infrastructure adapters

## Import Rules

- Prefer `@/shared/api` for the API client plus generated contracts and hooks.
- Prefer `@/shared/*` for cross-feature request infrastructure and browser-safe utilities.
- Prefer `@/features/<domain>/*` for feature-local utilities instead of adding new generic helpers under `lib/`.
- Do not import feature internals across domains. Intentional reuse must use a public `index.ts` and an explicit consumer allowlist in `scripts/arch-check.mjs`.
- The plugins public entry is shared only with the platform and settings composition screens. Its internal dialogs and helpers remain private.
- Architecture checks cover static imports, re-exports, literal dynamic imports, and relative paths. Computed import paths cannot be resolved statically.

## State Rules

- Auth state is verified through `/api/auth/me`; JWT credentials stay in the backend-issued HttpOnly cookie.
- Persisted tenant selection belongs in `tenant-store` and `shared/tenant/storage`.
- Pure UI shell state belongs in `ui-store`.
- Temporary screen state should stay inside the owning feature component or feature hook.

## File Organization

- Extract components when a single file starts mixing page orchestration and detailed table/editor rendering.
- Extract hooks when the logic is reusable or obscures the primary UI flow. Workspace controller hooks own orchestration; detailed rendering stays in components.
- Modal-owned floating controls must use the modal portal context so keyboard focus stays inside the dialog.
- Async dialog reads should use generated query hooks with cancellation and query keys that include the selected resource.
- Keep generated SDK imports routed through `@/shared/api` so `@/lib/sdk` can be regenerated without cascading through features.

## Production Baseline

- `pnpm lint`
- `pnpm typecheck`
- `pnpm arch-check`
- `pnpm check`

`pnpm check` runs architecture regression tests, boundary checks, ESLint, TypeScript, and Vitest. All must pass after architectural changes.

## Naming and Readability

- Use kebab-case filenames, PascalCase component/type names, and `use-` prefixes for hook files.
- Name feature types for their domain and purpose; avoid generic names such as `Extended` for feature-owned state.
- Prefer named event handlers when they coordinate multiple state updates. Keep state updaters pure.
- Reuse `shared/domain` labels instead of exposing raw backend status values or maintaining another label map.
- Do not manually rename generated SDK fields to match UI terminology; adapt them at the feature boundary.
- When a file combines orchestration, forms, and resource browsers, split by responsibility instead of imposing an arbitrary line limit.
