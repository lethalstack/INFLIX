# INFLIX database

[db.js](db.js) owns the shared libSQL client and the [migration directory](migrations/). The existing function names `getAuthDb` and `ensureAuthSchema` are also used outside authentication. The schema covers the following features.

| Versions | Data |
| --- | --- |
| 001–002 | Users, sessions, tokens and rate limits |
| 003 | Feedback |
| 004 | AI conversations, messages and attachments |
| 005–007 | World profiles, posts, connections, messages, reads and request history |
| 008–010 | Push subscriptions, jobs, post reminders and online alert timing |

Live room state is handled separately by the in-memory or Redis room server.

## Adding a migration

1. Add the next unused three-digit number and a lowercase descriptive name under `migrations/`, for example `011_post_index.sql`. Preserve published filenames and contents. The loader records the filename without its extension in `auth_schema_migrations`.
2. Keep each file compatible with the loader. It splits SQL on semicolons, including those inside strings or trigger bodies. Use simple statements and avoid embedded semicolons. Each file and its version record run together in a write batch.
3. Test against both a fresh local database and a disposable copy of the previous schema. Run initialization again to verify that applied migrations are skipped. Check old and new clients against the changed schema before removing any field.
4. Run `npm test`. Check relevant browser flows with isolated accounts. Before a production migration, verify the backup and recovery plan.

The server reads `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Never point local tests at production. Keep the migration files beside the loader in both serverless and container builds.
