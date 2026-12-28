-- Give the Supabase service roles the password from .env (POSTGRES_PASSWORD). Runs once, when the database is created.
-- Roles that this trimmed stack does not create (e.g. supabase_functions_admin for database webhooks) are skipped.
\set pgpass `echo "$POSTGRES_PASSWORD"`
select format('alter role %I with password %L', r, :'pgpass')
from unnest(array['authenticator', 'pgbouncer', 'supabase_auth_admin', 'supabase_functions_admin', 'supabase_storage_admin']) as r
where exists (select 1 from pg_roles where rolname = r)
\gexec
