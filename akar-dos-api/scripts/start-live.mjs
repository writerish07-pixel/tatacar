// Starts the live server: checks the settings, updates the database, makes the first login, then runs.
import { spawnSync } from 'node:child_process';

const problems = [];
if (!/^postgres(ql)?:\/\//.test(process.env.DATABASE_URL ?? '')) {
  problems.push('DATABASE_URL is missing. Add a PostgreSQL database and set DATABASE_URL to its address');
}
for (const key of ['JWT_SECRET', 'JWT_REFRESH_SECRET']) {
  if ((process.env[key] ?? '').length < 32) problems.push(`${key} is missing or too short. Use at least 32 random characters`);
}
if (process.env.JWT_SECRET && process.env.JWT_SECRET === process.env.JWT_REFRESH_SECRET) {
  problems.push('JWT_SECRET and JWT_REFRESH_SECRET must be different');
}
if (process.env.SEED_PASSWORD && process.env.SEED_PASSWORD.length < 10) {
  problems.push('SEED_PASSWORD must have at least 10 characters');
}
if (problems.length > 0) {
  console.error(`\nThe app cannot start. Fix these settings:\n- ${problems.join('\n- ')}\n`);
  process.exit(1);
}

const run = (...args) => {
  const { status } = spawnSync('npx', ['--no-install', ...args], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
};
run('prisma', 'migrate', 'deploy');
// Creates OWNER_01 only if it does not exist; it never changes a password.
if (process.env.SEED_PASSWORD) run('tsx', 'prisma/seed.ts');
else console.log('SEED_PASSWORD is not set, so no first login was created.');

await import('../dist/main.js');
