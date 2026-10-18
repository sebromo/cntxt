\set ON_ERROR_STOP on
\getenv cntxt_migrator_user CNTXT_MIGRATOR_USER
\getenv cntxt_migrator_password CNTXT_MIGRATOR_PASSWORD
\getenv cntxt_app_user CNTXT_APP_USER
\getenv cntxt_app_password CNTXT_APP_PASSWORD
\getenv cntxt_database CNTXT_DB_NAME

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
  :'cntxt_migrator_user',
  :'cntxt_migrator_password'
) \gexec

SELECT format(
  'CREATE ROLE %I WITH LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT',
  :'cntxt_app_user',
  :'cntxt_app_password'
) \gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'cntxt_database', :'cntxt_migrator_user') \gexec

\connect :"cntxt_database"

REVOKE CONNECT, TEMPORARY ON DATABASE :"cntxt_database" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"cntxt_database" TO :"cntxt_migrator_user", :"cntxt_app_user";
GRANT TEMPORARY ON DATABASE :"cntxt_database" TO :"cntxt_app_user";
CREATE SCHEMA cntxt AUTHORIZATION :"cntxt_migrator_user";
GRANT USAGE ON SCHEMA cntxt TO :"cntxt_app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"cntxt_migrator_user" IN SCHEMA cntxt
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"cntxt_app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"cntxt_migrator_user" IN SCHEMA cntxt
  GRANT USAGE, SELECT ON SEQUENCES TO :"cntxt_app_user";