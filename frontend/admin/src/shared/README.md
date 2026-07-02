# Frontend Shared Layer

This directory holds cross-feature primitives and infrastructure:

- `api/`: request client, generated API exports, future adapters
- `auth/`: session persistence and auth-side browser utilities
- `tenant/`: tenant selection persistence
- `ui/`: future cross-feature view primitives beyond `components/ui`
- `types/`: future shared domain types that should not live under a single feature

Feature modules should prefer importing shared infrastructure from here instead of
reaching into legacy `lib/*` modules directly.
