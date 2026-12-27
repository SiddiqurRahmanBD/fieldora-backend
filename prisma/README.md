# Prisma migration workflow

## Current state

The repository has a Prisma schema and SQL drafts, but no `prisma/migrations` history or `migration_lock.toml`. No migration has been applied as part of this work. The migration draft files are not deployable migrations and do not establish the state of any database.

The Prisma schema is the source for Prisma-managed tables, columns, standard indexes, unique constraints, and foreign keys. The custom SQL drafts describe database rules Prisma Schema Language cannot express: partial unique indexes, PostgreSQL exclusion constraints, and `CHECK` constraints. Review and reconcile those drafts before adding them to migration history. The payment active-per-invoice partial unique index is currently a separate draft under `migration-drafts`.

## Offline baseline procedure

The first migration must be generated from an empty database to the checked-in schema, using the exact installed Prisma version and a matching locally available schema engine:

```powershell
pnpm exec prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script
```

Capture that output as the first migration's `migration.sql` and add `migration_lock.toml` with PostgreSQL as provider. Review the SQL before accepting it. The baseline should contain Prisma-managed objects only; do not append the custom SQL drafts to the baseline. Validate the schema and generated SQL offline with matching local Prisma engines. If the engine is absent, stop and restore the matching Prisma toolchain in an approved controlled build environment; do not let Prisma download an engine implicitly.

The baseline output is for fresh database initialization. Creating it does not mean it has been applied to an existing database.

## Custom integrity migrations

After the baseline, add custom integrity rules in a separately named migration. Before the migration is authored, reconcile each draft with the current schema and service invariants, check catalog equivalents, and run the read-only data preflight against an explicitly authorized database. Resolve all existing violations before adding unique or exclusion constraints. Confirm the deployment role has permission to install `btree_gist`; otherwise provision the extension through the database operator before the constraint migration.

The draft rules include an active default Address uniqueness rule, one active Assignment per WorkOrder, non-overlapping active Appointment ranges, interval and availability bounds, positive review ratings, nonnegative money values, and an active Payment per Invoice. Decide explicitly whether each draft check is still required and whether it matches current business semantics. Cross-table ownership consistency is currently enforced in application services and is not automatically guaranteed by the listed independent foreign keys.

## Fresh and existing database workflows

For a new empty database, provision PostgreSQL and required extensions, then run the reviewed migration history with `prisma migrate deploy`. Generate the Prisma Client from the same committed schema and Prisma version as part of the build.

For a database that may already contain tables or data:

1. Take and verify a restorable backup.
2. Inspect schema objects, data, extension state, and any manually installed constraints using an authorized read-only review.
3. Compare the live database with the proposed baseline and all custom migrations.
4. If and only if the live schema is equivalent to the baseline, record that baseline as applied using the controlled adoption procedure. Never run the fresh baseline against existing tables.
5. If the live schema differs, write migrations from the observed state; do not mark an unmatched baseline applied and do not use `db push` to reconcile production.
6. Run data preflights and resolve conflicts before adding constraints.

No live database state or adoption decision is implied by these instructions.

## Development and production release

Use `prisma migrate dev` only against a disposable development database to create and review migrations. It can ask to reset a database when it detects drift; never use it against production or data that must be retained. Use `prisma migrate deploy` in one serialized CI/release job after backup and preflight approval and before routing application traffic to code that depends on the new schema. Do not run migrations from each Vercel function or application startup. Keep application rollouts compatible with both old and new schema during expand/backfill/contract changes.

`prisma migrate status` checks recorded migration history, not every custom index, extension, or constraint. Detect drift by comparing schema-derived migration SQL and explicitly checking PostgreSQL catalogs for custom objects. Keep the approved SQL, migration history, and Prisma schema changes in the same reviewed commit.

## Backup and rollback

Take a provider-supported backup or snapshot before a production migration and confirm the recovery point and restore procedure. Prefer a forward corrective migration for production. A SQL rollback draft can remove protections and may permit invalid concurrent writes; do not treat dropping constraints as a safe automatic rollback. For a failed migration, stop rollout, preserve logs, assess whether it was transactional and whether any statements committed, then restore or write a reviewed forward fix. Do not edit an already deployed migration file.

## Commands intentionally not provided as shortcuts

Do not use `prisma db push` as a production migration process. Do not automatically reset databases. Keep production migration application separate from Vercel function startup and require explicit review of generated SQL and existing-database adoption.
