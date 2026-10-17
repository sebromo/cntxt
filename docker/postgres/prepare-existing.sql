\set ON_ERROR_STOP on
\getenv cntxt_migrator_user CNTXT_MIGRATOR_USER
\getenv cntxt_migrator_password CNTXT_MIGRATOR_PASSWORD
\getenv cntxt_app_user CNTXT_APP_USER
\getenv cntxt_app_password CNTXT_APP_PASSWORD

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
  :'cntxt_migrator_user',
  :'cntxt_migrator_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'cntxt_migrator_user')
\gexec

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
  :'cntxt_app_user',
  :'cntxt_app_password'
)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'cntxt_app_user')
\gexec

ALTER ROLE :"cntxt_migrator_user" NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
ALTER ROLE :"cntxt_app_user" NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;

SELECT format('REVOKE %I FROM %I', granted_role.rolname, member_role.rolname)
FROM pg_auth_members AS membership
JOIN pg_roles AS granted_role ON granted_role.oid = membership.roleid
JOIN pg_roles AS member_role ON member_role.oid = membership.member
WHERE member_role.rolname IN (:'cntxt_migrator_user', :'cntxt_app_user')
\gexec

SELECT format('ALTER DATABASE %I OWNER TO %I', current_database(), :'cntxt_migrator_user') \gexec

SELECT format('CREATE SCHEMA cntxt AUTHORIZATION %I', :'cntxt_migrator_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cntxt')
\gexec
ALTER SCHEMA cntxt OWNER TO :"cntxt_migrator_user";

SELECT format(
  'ALTER %s %I.%I OWNER TO %I',
  CASE relation.relkind
    WHEN 'S' THEN 'SEQUENCE'
    WHEN 'v' THEN 'VIEW'
    WHEN 'm' THEN 'MATERIALIZED VIEW'
    WHEN 'f' THEN 'FOREIGN TABLE'
    ELSE 'TABLE'
  END,
  schema.nspname,
  relation.relname,
  :'cntxt_migrator_user'
)
FROM pg_class AS relation
JOIN pg_namespace AS schema ON schema.oid = relation.relnamespace
WHERE schema.nspname = 'cntxt'
  AND relation.relkind IN ('r', 'p', 'S', 'v', 'm', 'f')
  AND pg_get_userbyid(relation.relowner) <> :'cntxt_migrator_user'
\gexec

SELECT format(
  'ALTER FUNCTION %I.%I(%s) OWNER TO %I',
  schema.nspname,
  routine.proname,
  pg_get_function_identity_arguments(routine.oid),
  :'cntxt_migrator_user'
)
FROM pg_proc AS routine
JOIN pg_namespace AS schema ON schema.oid = routine.pronamespace
WHERE schema.nspname = 'cntxt'
  AND pg_get_userbyid(routine.proowner) <> :'cntxt_migrator_user'
\gexec

SELECT format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('REVOKE CREATE, TEMPORARY ON DATABASE %I FROM %I', current_database(), :'cntxt_app_user') \gexec
SELECT format(
  'GRANT CONNECT ON DATABASE %I TO %I, %I',
  current_database(),
  :'cntxt_migrator_user',
  :'cntxt_app_user'
) \gexec
REVOKE CREATE ON SCHEMA cntxt FROM PUBLIC;
REVOKE CREATE ON SCHEMA cntxt FROM :"cntxt_app_user";
GRANT USAGE ON SCHEMA cntxt TO :"cntxt_app_user";
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA cntxt TO :"cntxt_app_user";
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA cntxt TO :"cntxt_app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"cntxt_migrator_user" IN SCHEMA cntxt
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"cntxt_app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"cntxt_migrator_user" IN SCHEMA cntxt
  GRANT USAGE, SELECT ON SEQUENCES TO :"cntxt_app_user";

SELECT 'REVOKE ALL PRIVILEGES ON TABLE cntxt.schema_migrations FROM PUBLIC'
WHERE to_regclass('cntxt.schema_migrations') IS NOT NULL
\gexec
SELECT format('REVOKE ALL PRIVILEGES ON TABLE cntxt.schema_migrations FROM %I', :'cntxt_app_user')
WHERE to_regclass('cntxt.schema_migrations') IS NOT NULL
\gexec