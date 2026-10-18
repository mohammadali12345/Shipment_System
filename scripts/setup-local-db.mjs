/**
 * One-time local PostgreSQL setup for ship_erp development.
 * Requires POSTGRES_ADMIN_PASSWORD (postgres superuser) in the environment.
 * Reads ship_erp credentials from DATABASE_URL in .env — never commit real secrets.
 */
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');
const psql =
  process.env.PSQL_PATH ??
  'C:\\Program Files\\PostgreSQL\\15\\bin\\psql.exe';

function loadDatabaseUrl() {
  const raw = readFileSync(envPath, 'utf8');
  const match = raw.match(/^DATABASE_URL=(.+)$/m);
  if (!match) throw new Error('DATABASE_URL not found in .env');
  const url = match[1].replace(/^["']|["']$/g, '');
  const parsed = new URL(url);
  return {
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, '').split('?')[0],
  };
}

function runPsql(adminPassword, args) {
  const result = spawnSync(psql, args, {
    env: { ...process.env, PGPASSWORD: adminPassword },
    encoding: 'utf8',
    shell: false,
  });
  if (result.status !== 0) {
    const err = (result.stderr || result.stdout || '').trim();
    throw new Error(err || `psql exited with code ${result.status}`);
  }
  return (result.stdout || '').trim();
}

const adminPassword = process.env.POSTGRES_ADMIN_PASSWORD;
if (!adminPassword) {
  console.error('Set POSTGRES_ADMIN_PASSWORD (postgres superuser password) and re-run.');
  process.exit(1);
}

const { user, password, database } = loadDatabaseUrl();
const host = process.env.PGHOST ?? '127.0.0.1';
const baseArgs = ['-w', '-h', host, '-U', 'postgres', '-d', 'postgres'];

console.log('Ensuring role exists...');
const roleSql = `
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${user}') THEN
    CREATE ROLE ${user} WITH LOGIN PASSWORD '${password.replace(/'/g, "''")}';
  ELSE
    ALTER ROLE ${user} WITH LOGIN PASSWORD '${password.replace(/'/g, "''")}';
  END IF;
END
$$;
`;
runPsql(adminPassword, [...baseArgs, '-c', roleSql]);

console.log('Ensuring database exists...');
const exists = runPsql(
  adminPassword,
  [...baseArgs, '-tAc', `SELECT 1 FROM pg_database WHERE datname = '${database}'`],
);
if (exists !== '1') {
  runPsql(adminPassword, [...baseArgs, '-c', `CREATE DATABASE ${database} OWNER ${user}`]);
  console.log(`Created database ${database}.`);
} else {
  console.log(`Database ${database} already exists.`);
}

console.log('Applying schema grants...');
const grantsPath = join(root, 'scripts', 'setup-ship-erp-grants.sql');
runPsql(adminPassword, [...baseArgs, '-d', database, '-f', grantsPath]);

console.log('Verifying ship_erp login...');
runPsql(password, ['-w', '-h', host, '-U', user, '-d', database, '-c', 'SELECT current_user, current_database();']);

console.log('Local database setup complete.');
