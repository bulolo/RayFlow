# Frontend Architecture

## Layering

- `app/`: route entry, layout, page-level composition only
- `features/`: business modules grouped by domain, owning feature UI and local logic
- `components/`: shared presentational building blocks
- `shared/`: cross-feature infrastructure such as API, auth utilities, tenant persistence
- `stores/`: global client state with clear ownership boundaries
- `lib/`: generated SDK, app utilities, and narrow infrastructure adapters

## Import Rules

- Use `@/shared/api` for generated contracts, request functions and hooks.
- Prefer `@/shared/*` for cross-feature request infrastructure and browser-safe utilities.
- Prefer `@/features/<domain>/*` for feature-local utilities instead of adding new generic helpers under `lib/`.
- Routes import business modules through each feature's root `index.ts`. Export only the components, types and helpers that callers need.
- Shared infrastructure and reusable UI sit below routes and features in the dependency graph. Feature code can be composed by routes and uses shared infrastructure for common concerns.
- Cross-feature imports must use the target feature's public entry and an explicit consumer allowlist in `scripts/architecture-imports.mjs`.
- Platform and settings use the plugin management screen. Development and scheduler use the exported monitoring and lineage dialogs.
- Architecture checks cover static imports, re-exports, literal dynamic imports, and relative paths. Computed import paths cannot be resolved statically.

## State Rules

- Auth state is verified through `/api/auth/me`; JWT credentials stay in the backend-issued HttpOnly cookie.
- Persisted tenant selection belongs in `tenant-store` and `shared/tenant/storage`.
- Pure UI shell state belongs in `ui-store`.
- Temporary screen state should stay inside the owning feature component or feature hook.

## File Organization

- Extract components when a single file starts mixing page orchestration and detailed table/editor rendering.
- Keep a panel's resource queries and main mutations in its panel entry. Keep table controls and dialog state with their owning view, and keep data transformation or graph algorithms in the feature's `lib/`.
- Extract hooks when the logic is reusable or obscures the primary UI flow. Workspace controller hooks own orchestration; detailed rendering stays in components.
- Keep editor drafts and transient requests with the component that owns them. Use a resource key when a selection change should reset both the draft and its request state.
- Modal-owned floating controls must use the modal portal context so keyboard focus stays inside the dialog.
- Async dialog reads should use generated query hooks with cancellation and query keys that include the selected resource.
- Workspace-wide option queries use the active workspace in the query key. Pass the query signal through each request when collecting pages.
- Keep generated SDK imports routed through `@/shared/api` so `@/lib/sdk` can be regenerated without cascading through features.

## Production Baseline

- `pnpm lint`
- `pnpm typecheck`
- `pnpm arch-check`
- `pnpm check`

`pnpm check` runs architecture regression tests, boundary checks, ESLint, TypeScript, and Vitest. All must pass after architectural changes.

## Naming and Readability

- Use kebab-case filenames, PascalCase component/type names, and `use-` prefixes for hook files.
- The architecture check enforces lowercase kebab-case TypeScript filenames, including dot suffixes such as `.test.tsx`. Generated SDK files are exempt.
- Name feature types for their domain and purpose; avoid generic names such as `Extended` for feature-owned state.
- Prefer named event handlers when they coordinate multiple state updates. Keep state updaters pure.
- Reuse `shared/domain` labels instead of exposing raw backend status values or maintaining another label map.
- Do not manually rename generated SDK fields to match UI terminology; adapt them at the feature boundary.
- When a file combines orchestration, forms, and resource browsers, split by responsibility instead of imposing an arbitrary line limit.
