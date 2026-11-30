const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { closeSync, mkdtempSync, openSync, renameSync, statSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { performance } = require('node:perf_hooks');

const root = resolve(__dirname, '..');
const sourceDb = 'ecoshare';
const tables = ['User', 'Listing', 'Reservation', 'Notification', 'Complaint', 'ModerationAction'];
const rowCountsSql = tables.map((table) =>
  `SELECT '${table}' AS table_name, count(*) AS rows FROM "${table}"`,
).join('\nUNION ALL\n') + '\nORDER BY 1;\n';

function postgres(args, label, options = {}) {
  const result = spawnSync('docker', ['compose', 'exec', '-T', 'db', ...args], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    ...options,
  });
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  if (result.status !== 0) {
    const detail = result.stderr?.trim() || result.stdout?.trim() || result.signal || result.status;
    throw new Error(`${label}: ${detail}`);
  }
  return result.stdout;
}

function rowCounts(database) {
  const output = postgres(
    ['psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'ecoshare', '-d', database, '-qAt'],
    `Читання таблиць ${database}`,
    { input: rowCountsSql },
  );
  const counts = new Map();
  for (const row of output.trim().split(/\r?\n/)) {
    const [table, count] = row.split('|');
    if (tables.includes(table) && /^\d+$/.test(count ?? '')) counts.set(table, count);
  }
  if (counts.size !== tables.length) throw new Error(`Неповна відповідь PostgreSQL: ${database}`);
  return counts;
}

function main() {
  const original = rowCounts(sourceDb);
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const restoredDb = `ecoshare_restore_${stamp}_${randomBytes(3).toString('hex')}`;
  const directory = mkdtempSync(join(tmpdir(), 'ecoshare-lab5-'));
  const partial = join(directory, 'ecoshare.dump.partial');
  const archive = join(directory, 'ecoshare.dump');

  // Redirect the native file descriptors to keep the archive binary on Windows as well.
  const output = openSync(partial, 'wx', 0o600);
  try {
    postgres(['pg_dump', '-U', 'ecoshare', '-F', 'c', sourceDb], 'Створення архіву', {
      stdio: ['ignore', output, 'pipe'],
    });
  } finally {
    closeSync(output);
  }
  renameSync(partial, archive);
  console.log(`Резервна копія: ${archive} (${statSync(archive).size} байтів)`);
  console.log(`База для пробного відновлення: ${restoredDb}`);

  const started = performance.now();
  postgres(['createdb', '-U', 'ecoshare', restoredDb], 'Створення окремої бази');

  const input = openSync(archive, 'r');
  try {
    postgres(['pg_restore', '--exit-on-error', '--no-owner', '-U', 'ecoshare', '-d', restoredDb],
      'Відновлення архіву', { stdio: [input, 'pipe', 'pipe'] });
  } finally {
    closeSync(input);
  }

  const restored = rowCounts(restoredDb);
  const seconds = ((performance.now() - started) / 1000).toFixed(2);
  console.table(tables.map((table) => ({
    table,
    original: original.get(table),
    restored: restored.get(table),
  })));
  if (tables.some((table) => original.get(table) !== restored.get(table))) {
    throw new Error('Кількість рядків різниться. Перевірте, чи не було змін у вихідній БД під час прогону.');
  }
  console.log(`PASS: архів відновлено, кількість рядків збігається. Час відновлення та перевірки: ${seconds} с.`);
}

try {
  main();
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exitCode = 1;
}
