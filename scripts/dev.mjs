import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveLanIPv4 } from './lan-config.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const backend = path.join(root, 'backend');
const args = process.argv.slice(2);
const lanMode = args.includes('--lan');
const ipArgumentIndex = args.findIndex((argument) => argument === '--ip' || argument.startsWith('--ip='));
let manualIp;
if (ipArgumentIndex >= 0) {
  manualIp = args[ipArgumentIndex].startsWith('--ip=')
    ? args[ipArgumentIndex].slice('--ip='.length)
    : args[ipArgumentIndex + 1];
}
const unknownArgs = args.filter((argument, index) => argument !== '--lan'
  && argument !== '--ip'
  && !argument.startsWith('--ip=')
  && args[index - 1] !== '--ip');
if (!lanMode && ipArgumentIndex >= 0) unknownArgs.push('--ip requires LAN mode');
if (unknownArgs.length || (ipArgumentIndex >= 0 && !manualIp)) {
  console.error(`Unsupported dev:stack argument(s): ${unknownArgs.join(', ') || '--ip needs an address'}`);
  console.error('Use npm run dev:stack:lan [-- --ip 192.168.1.20] for LAN mode.');
  process.exit(1);
}

let lanAddress;
if (lanMode) {
  try {
    let physicalInterfaceNames;
    if (process.platform === 'win32') {
      const physicalAdapters = spawnSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        'Get-NetAdapter -Physical | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress',
      ], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
      if (physicalAdapters.status === 0 && physicalAdapters.stdout?.trim()) {
        const parsedNames = JSON.parse(physicalAdapters.stdout);
        const names = (Array.isArray(parsedNames) ? parsedNames : [parsedNames])
          .filter((name) => typeof name === 'string');
        if (names.length) physicalInterfaceNames = new Set(names);
      }
    }
    lanAddress = resolveLanIPv4({ manualAddress: manualIp, physicalInterfaceNames });
  } catch (error) {
    console.error(`Could not select the LAN IPv4 address: ${error.message}`);
    process.exit(1);
  }
}

const requiredEnvFiles = [path.join(root, '.env'), path.join(backend, '.env')];
const missingEnvFiles = requiredEnvFiles.filter((file) => !existsSync(file));
if (missingEnvFiles.length) {
  console.error('Create these local files from their examples before starting:');
  for (const file of missingEnvFiles) console.error(`  ${path.relative(root, file)}`);
  console.error('The script checks file presence only; it does not read their contents.');
  process.exit(1);
}

const compose = spawnSync('docker', [
  'compose', '-f', path.join(backend, 'compose.yaml'), 'up', '-d', '--wait', 'postgres',
], { cwd: root, stdio: 'inherit' });
if (compose.error || compose.status !== 0) {
  console.error('Could not start the local Compose PostgreSQL service.');
  process.exit(compose.status || 1);
}

const databaseUrl = 'postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev';
const prismaCli = path.join(backend, 'node_modules', 'prisma', 'dist', 'prisma.js');
const migrationStatus = spawnSync(process.execPath, [
  prismaCli, 'migration', 'status', '--db', databaseUrl,
], { cwd: backend, encoding: 'utf8' });
const migrationOutput = `${migrationStatus.stdout ?? ''}${migrationStatus.stderr ?? ''}`;
if (migrationStatus.error || migrationStatus.status !== 0 || /\b\d+ pending\b|\bpending\s*$/m.test(migrationOutput)) {
  console.error('HomeOps database schema is not ready. Apply the repository migrations to the local Compose database, then restart:');
  console.error('  npm --prefix backend run db:migrate -- --db postgresql://homeops:homeops_dev_only@127.0.0.1:15432/homeops_dev');
  if (migrationOutput.trim()) console.error(migrationOutput.trim());
  process.exit(migrationStatus.status || 1);
}
if (!migrationOutput.includes('Up to date')) {
  console.error('Could not verify the local HomeOps database schema. Check the migration status above before starting the API.');
  if (migrationOutput.trim()) console.error(migrationOutput.trim());
  process.exit(migrationStatus.status || 1);
}
console.log('Local HomeOps database schema is up to date.');

const common = {
  stdio: 'inherit',
};
const localOrigin = 'http://localhost:5173';
const frontendOrigin = lanMode ? `http://${lanAddress}:5173` : localOrigin;
const apiOrigin = lanMode ? `http://${lanAddress}:3000` : 'http://localhost:3000';
const allowedOrigins = [...new Set([localOrigin, frontendOrigin])];
const backendEnv = {
  ...process.env,
  DATABASE_URL: databaseUrl,
  PORT: '3000',
  FRONTEND_ORIGIN: frontendOrigin,
  FRONTEND_ORIGINS: allowedOrigins.join(','),
};
const frontendEnv = { ...process.env };
if (lanMode) {
  backendEnv.HOMEOPS_LAN_HOST = lanAddress;
  backendEnv.CLERK_AUTHORIZED_PARTIES = allowedOrigins.join(',');
  frontendEnv.VITE_API_URL = apiOrigin;
  frontendEnv.VITE_ALLOWED_REDIRECT_ORIGINS = allowedOrigins.join(',');
}
const children = [
  spawn(process.execPath, [path.join(backend, 'node_modules', '@nestjs', 'cli', 'bin', 'nest.js'), 'start', '--watch'], {
    ...common,
    cwd: backend,
    env: backendEnv,
  }),
  spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', lanMode ? '0.0.0.0' : '127.0.0.1', '--port', '5173', '--strictPort'], {
    ...common,
    cwd: root,
    env: frontendEnv,
  }),
];

let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) if (child.exitCode === null) child.kill();
}
for (const child of children) {
  child.on('error', (error) => { console.error(`Could not start a development process: ${error.message}`); stop(1); });
  child.on('exit', (code) => { if (!stopping) stop(code ?? 1); });
}
process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));

if (lanMode) {
  console.log('\nHomeOps LAN Development');
  console.log(`- Local frontend: ${localOrigin}`);
  console.log(`- Mobile frontend: ${frontendOrigin}`);
  console.log(`- API: ${apiOrigin}`);
  console.log('- PostgreSQL: Local only (127.0.0.1:15432)');
  console.log('- Clerk: Development instance (keys remain in local env files)');
  console.log('- Database migrations are checked but never applied by this command.');
} else {
  console.log('HomeOps local stack: frontend http://localhost:5173, backend http://localhost:3000');
  console.log('This command does not apply database migrations.');
}
