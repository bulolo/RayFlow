# Frontend Shared Layer

This directory holds cross-feature primitives and infrastructure:

- `api/`: request client and API adapters
- `browser/`: browser file download lifecycle; features own file formats and validation
- `auth/`: safe redirect handling and other credential-free auth utilities
- `domain/`: cross-feature pure domain helpers and labels
- `tenant/`: tenant selection persistence
- `ui/`: cross-feature display helpers beyond `components/ui`
- `types/`: future shared domain types that should not live under a single feature

Frontend rules:

- Feature modules import generated SDK hooks and types from `@/shared/api`.
- `@/lib/sdk` is generated code and should not be edited manually.
- `@/lib/*` holds small app infrastructure such as `utils`, `error-message`, and app config.
- Cross-feature domain helpers belong in `shared/domain`; do not import another feature just to reuse a label or formatter.
- Cross-feature UI helpers belong in `shared/ui`; feature-specific UI stays inside its feature module.
- Avoid production imports from files named `mock`; empty states should be explicit in the consuming feature.
