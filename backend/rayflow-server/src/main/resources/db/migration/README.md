# Database migration naming

Applied Flyway migrations are immutable: never rename, edit, or remove a migration that may have run in an environment.

New migrations use one aggregated file per release: `V<release>__changes.sql`, for example:

- `V1.1.2__changes.sql`
- `V1.2.3__changes.sql`
- `V1.2.4__changes.sql`

All schema changes for a release must be added before that release is deployed. Historical migrations keep their existing names for Flyway compatibility.
