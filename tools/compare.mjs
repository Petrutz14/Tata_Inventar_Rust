// Runs the Node version and the Rust version side by side, sends both the same requests
// and reports every difference.
//
//   node tools/compare.mjs <folder of the Node app> [number of random requests] [seed]
//
// Needs Node 24 and `cargo build --release`. Nothing outside temporary folders is written,
// and the "Google Sheet" is a stand-in on this computer.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const here = resolve(import.meta.dirname, '..');
const nodeApp = resolve(process.argv[2] ?? join(here, '..', 'Tata_Inventar'));
const randomCount = Number(process.argv[3] ?? 3000);
let seed = Number(process.argv[4] ?? 1);
const exe = process.env.REGISTRU_EXE || join(here, 'target', 'release', process.platform === 'win32' ? 'Registru.exe' : 'Registru');

const work = mkdtempSync(join(tmpdir(), 'registru-compare-'));
const running = new Set();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

let checks = 0;
const differences = [];
function same(label, a, b) {
  checks++;
  const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
  if (left !== right) differences.push({ label, node: left?.slice(0, 600), rust: right?.slice(0, 600) });
}

async function start(kind, dir, port) {
  const env = { ...process.env, DATA_DIR: dir, PORT: String(port), NO_OPEN: '1', HOST: '' };
  const [command, args] = kind === 'node' ? [process.execPath, [join(nodeApp, 'server', 'index.js')]] : [exe, []];
  const child = spawn(command, args, { env, stdio: ['ignore', 'ignore', 'pipe'] });
  let errors = '';
  child.stderr.on('data', (d) => (errors += d));
  const server = { kind, dir, port, child, errors: () => errors };
  running.add(server);
  for (let i = 0; i < 200; i++) {
    await sleep(50);
    if ((await request(server, 'GET', '/api/data').catch(() => null))?.status === 200) return server;
  }
  throw new Error(`${kind} did not start: ${errors}`);
}

async function stop(server) {
  running.delete(server);
  if (server.child.exitCode !== null) return;
  const gone = new Promise((done) => server.child.once('exit', done));
  server.child.kill();
  await gone;
}

/** "§" in a body stands for the server's own data folder. */
function request(server, method, path, { body, headers = {} } = {}) {
  let data = typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body;
  if (typeof data === 'string') data = Buffer.from(data.replaceAll('§', JSON.stringify(server.dir).slice(1, -1)));
  const sent = { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers };
  if (method !== 'GET') sent['content-length'] = data?.length ?? 0;
  return new Promise((done, fail) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, method, path, headers: sent }, (res) => {
      const parts = [];
      res.on('data', (d) => parts.push(d));
      res.on('end', () => done({ status: res.statusCode, headers: res.headers, raw: Buffer.concat(parts) }));
    });
    req.on('error', fail);
    req.end(data);
  });
}

/** Hides what is allowed to differ: times, random keys, folder names and generated file names. */
function mask(value, server) {
  const dir = JSON.stringify(server.dir).slice(1, -1);
  const text = JSON.stringify(value ?? null)
    .replaceAll(dir.replaceAll('\\', '\\\\'), '<DATA>')
    .replaceAll(dir, '<DATA>')
    .replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g, '<TIME>')
    .replace(/registry-\d{8}-\d{6}-\d{3}\.db/g, '<BACKUP>');
  // Each program was given its own address on the stand-in sheet.
  const address = new RegExp(`127\\.0\\.0\\.1:${sheetPort}/(node|rust)/`, 'g');
  return JSON.parse(text.replace(address, '<SHEET>/'), (key, v) => {
    if (key === 'thumb_version') return v > 0 ? 1 : v;
    if (key === 'sheet_key' || (key === 'key' && typeof v === 'string' && v.length >= 32)) return '<KEY>';
    if (key === 'initials') return undefined; // a setting only this version has
    if (key === 'canQuit') return undefined; // the program without a window always offers Close
    if (['detail', 'problem', 'version'].includes(key)) return undefined; // what only this version reports
    if (v === 'too_large') return 'invalid_image'; // the Node version called every oversized request a bad image
    return v;
  });
}

function summary(server, response) {
  const type = response.headers['content-type'] ?? '';
  const { status } = response;
  // Only the status matters where there is nothing for the screens to read.
  if ([403, 404, 415].includes(status)) return { status };
  let body = response.raw.toString('base64');
  if (type.startsWith('application/json')) body = mask(JSON.parse(response.raw), server);
  else if (type.startsWith('text/csv')) body = response.raw.toString('utf8');
  return { status, type: type.toLowerCase(), disposition: response.headers['content-disposition'], cache: type.startsWith('image/') ? response.headers['cache-control'] : undefined, body };
}

let pair;
const counts = {};
async function both(method, path, options) {
  const replies = [];
  for (const server of pair) replies.push(summary(server, await request(server, method, path, options)));
  counts[replies[0].status] = (counts[replies[0].status] ?? 0) + 1;
  const shown = typeof options?.body === 'string' ? options.body : JSON.stringify(options?.body);
  same(`${method} ${path} ${shown?.slice(0, 200) ?? ''}`, replies[0], replies[1]);
  return replies[0];
}

function tables(server) {
  const db = new DatabaseSync(join(server.dir, 'registry.db'), { readOnly: true });
  const out = { version: db.prepare('PRAGMA user_version').get().user_version };
  out.schema = db.prepare("SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map((r) => ({ ...r, sql: r.sql?.replace(/\s+/g, ' ') }));
  for (const { name } of db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) {
    out[name] = db.prepare(`SELECT * FROM "${name}" ORDER BY rowid`).all().map((row) => {
      for (const [k, v] of Object.entries(row)) if (v instanceof Uint8Array) row[k] = Buffer.from(v).toString('base64');
      if (row.key === 'sheet_key') row.value = '<KEY>';
      return row;
    });
  }
  db.close();
  return mask(out, server);
}

const write = (server, sql, ...values) => {
  const db = new DatabaseSync(join(server.dir, 'registry.db'));
  db.exec('PRAGMA busy_timeout = 5000');
  db.prepare(sql).run(...values);
  db.close();
};

// ---------------------------------------------------------------- the stand-in sheet

const mock = { mode: 'ok', received: {} };
const sheet = http.createServer((req, res) => {
  const parts = [];
  req.on('data', (d) => parts.push(d));
  req.on('end', () => {
    const [, who, step] = req.url.split('/');
    if (step === 'exec') {
      mock.received[who].push({ method: req.method, type: req.headers['content-type'], body: JSON.parse(Buffer.concat(parts)) });
      res.writeHead(302, { location: `/${who}/reply` }).end();
    } else if (mock.mode === 'denied') res.end('<html>Sign in</html>');
    else res.end(JSON.stringify(mock.mode === 'ok' ? { ok: true } : { ok: false, error: mock.mode }));
  });
});
await new Promise((done) => sheet.listen(0, '127.0.0.1', done));
const sheetPort = sheet.address().port;

// ---------------------------------------------------------------- random requests

const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;
const int = (n) => Math.floor(rand() * n);

const odd = [null, '', ' ', '0', '1', 1, 0, -1, 2, 3, 30, 1.5, '3', ' 7 ', '1e2', '0x10', true, false, [], [5], {}, 'abc', '-0', '.5', '5.', 'Infinity', 'NaN', 100000];
const words = ['Pod', 'Turn', ' spațiu ', 'ș ț "quoted"; , text', 'line\nbreak', '=SUM(A1)', '+1', '-x', '@a', '\tTab', '', '  ', 'Cluj', 'x'.repeat(80), '😀 ﬁ', '\ufeff padded \u00a0'];
const maybe = (good, bad = odd, p = 0.8) => (chance(p) ? pick(good) : pick(bad));
const some = (object, p) => Object.fromEntries(Object.entries(object).filter(() => chance(p)).map(([k, make]) => [k, make()]));

const jpeg = Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from('picture')]).toString('base64');
const photoInput = {
  title: () => maybe(words),
  series: () => maybe(words),
  year: () => maybe([2024, 2025, 2026, '2026'], [1899, 2101, ...odd], 0.9),
  taken_date: () => maybe(['', '2026-05-01', '2025-05-01', '2024-02-29'], ['2026-02-30', '2026-13-01', '1800-01-01', '2026-5-1', 'abc', null]),
  location: () => maybe(words),
  public_space: () => maybe([true, false, 1, 0]),
  notes: () => maybe(words),
  le_cap: () => maybe([1, 2, 3, 15, 30, '', 0]),
  ap_count: () => maybe([0, 1, 2, 3, '']),
  has_oe: () => maybe([true, false]),
  raw_file: () => maybe(words),
  rights_notes: () => maybe(['', 'Drepturi']),
  site_status: () => maybe(['draft', 'published', 'archived']),
  archived: () => chance(0.15),
};
const printInput = {
  status: () => maybe(['available', 'reserved', 'sold', 'retired', 'void']),
  size_id: () => maybe([1, 2, 3, 4, '2']),
  paper: () => maybe(words),
  price: () => maybe([null, '', 150, '150,50', '99.999', 1.005, 0, '1e2', '  12  '], ['-1', 'abc', '1,2,3', true, [], {}, -5]),
  sold_date: () => maybe(['', '2026-12-01', '2026-99-99'], ['1/2/2026', null, 'x']),
  order_id: () => maybe(words),
  country: () => maybe(['RO', 'DE', '']),
  hologram: () => maybe(['H-1', '']),
  coa_note: () => maybe(words),
  void_reason: () => maybe(words),
};

async function randomRequest(ids) {
  const id = (list) => (chance(0.94) && list.length ? pick(list) : pick([0, -1, 999, 'abc', '1.5', '1e0', '%20', '0x1']));
  const kind = int(20);
  if (kind < 3) {
    const body = some(photoInput, 0.5);
    if (chance(0.85)) Object.assign(body, { title: maybe(words), year: 2026, le_cap: maybe([2, 3, 5, '']) });
    if (chance(0.1)) body.thumbnail = pick([jpeg, 'bm9wZQ==', '', 5]);
    const made = await both('POST', '/api/photos', { body });
    if (made.status === 200) ids.photos.push(made.body.id);
  } else if (kind < 5) await both('PUT', `/api/photos/${id(ids.photos)}`, { body: some(photoInput, 0.2) });
  else if (kind < 10) {
    const body = { kind: maybe(['LE', 'LE', 'OE', 'AP']), size_id: maybe([1, 2, 3, 4]), paper: maybe(words) };
    if (chance(0.5)) body.count = maybe([1, 2, 3], [0, 101, 1.5, '2', null, 'x', 100]);
    const made = await both('POST', `/api/photos/${id(ids.photos)}/prints`, { body });
    if (made.status === 200) ids.prints.push(...made.body.map((p) => p.id));
  } else if (kind < 14) await both('PUT', `/api/prints/${id(ids.prints)}`, { body: some(printInput, 0.25) });
  else if (kind === 14) await both('POST', `/api/prints/${id(ids.prints)}/reprint`, { body: some({ note: () => maybe(words) }, 0.5) });
  else if (kind === 15) await both('GET', pick([`/api/prints/${id(ids.prints)}/history`, `/api/photos/${id(ids.photos)}/history`]));
  else if (kind === 16) {
    const which = int(4);
    if (which === 0) await both('POST', '/api/sizes', { body: { name: maybe(['B1', 'b2', ' 10x15 ', 'A3', 'PANO']), dimensions: maybe(['', '10 x 15']) } });
    else if (which === 1) await both('DELETE', `/api/sizes/${1 + int(12)}`);
    else if (which === 2) await both('POST', '/api/caps', { body: { value: maybe([5, 7, 12, 30, '45']) } });
    else await both('DELETE', `/api/caps/${1 + int(8)}`);
  } else if (kind === 17) {
    await both('PUT', '/api/settings', {
      body: some({
        ap_limit: () => maybe([0, 1, 2, '3']),
        csv_separator: () => maybe([',', ';']),
        verify_url: () => maybe(['', 'https://example.test/v?cod=', 'HTTP://a.test/'], ['ftp://x', 'abc', 5]),
      }, 0.5),
    });
  } else if (kind === 18) {
    const path = `/api/photos/${id(ids.photos)}/thumbnail`;
    const which = int(3);
    if (which === 0) await both('PUT', path, { body: { data: pick([jpeg, jpeg, 'bm9wZQ==', '', '%%%', 7]) } });
    else if (which === 1) await both('DELETE', path);
    else await both('GET', path);
  } else await both('GET', pick(['/api/data', '/api/export.csv?lang=ro', '/api/export.csv?lang=en', '/api/export.csv', `/api/photos/${id(ids.photos)}/folder`]));
}

// ---------------------------------------------------------------- fixed cases

async function fixedCases() {
  await both('GET', '/api/data');
  for (const body of [{}, { title: '  ' }, { title: 'x' }, { title: 'x', year: 'abc' }, { title: 'x', year: 1800 }, [], [1], 'null', '"text"', '5', '{', '{"title":', 'title=x', '']) {
    await both('POST', '/api/photos', { body });
  }
  const made = await both('POST', '/api/photos', { body: { title: 'Pod', year: '2026', le_cap: '30', has_oe: true, thumbnail: jpeg } });
  const id = made.body.id;
  await both('POST', `/api/photos/${id}/prints`, { body: { kind: 'LE', size_id: '3', count: '2' } });
  for (const price of ['150,50', '', null, 'abc', -1, '12.345']) await both('PUT', '/api/prints/1', { body: { price } });
  await both('PUT', '/api/prints/1', { body: { status: 'void', void_reason: ' ' } });
  await both('POST', `/api/photos/${id}/prints`, { body: { kind: 'LE', size_id: 3, count: 29 } }); // one over the cap
  await both('POST', `/api/photos/${id}/prints`, { body: { kind: 'AP', size_id: 3 } });
  await both('GET', `/api/photos/${id}/thumbnail`);
  await both('GET', `/api/photos/${id}/folder`);
  await both('POST', `/api/photos/${id}/folder`, {});
  await both('POST', `/api/photos/999/folder/open`, {});
  // Sent in two steps: unlike Node, a new photo whose folder cannot be made is refused here.
  const rel = await both('POST', '/api/photos', { body: { title: 'Rel', year: 2026 } });
  await both('PUT', `/api/photos/${rel.body.id}`, { body: { folder: 'somewhere' } });
  await both('POST', `/api/photos/${rel.body.id}/folder`, {});
  await both('POST', `/api/photos/${rel.body.id}/folder/open`, {});

  // Requests another website could send, and things that do not exist.
  await both('GET', '/api/data', { headers: { host: 'evil.example' } });
  await both('GET', '/api/data', { headers: { host: '127.0.0.1.evil.example' } });
  await both('GET', '/api/data', { headers: { host: 'localhost:1' } });
  await both('POST', '/api/backup', { headers: { 'content-type': 'text/plain' } });
  await both('POST', '/api/backup', { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'a=1' });
  await both('GET', '/api/nothing');
  await both('GET', '/../registry.db');
  await both('GET', '/nothing.js');
  await both('PUT', '/api/data', { body: {} });

  // Sizes of request.
  await both('POST', '/api/sizes', { body: { name: 'BIG', dimensions: 'x'.repeat(110_000) } });
  await both('POST', '/api/photos', { body: { title: 'Big', year: 2026, notes: 'x'.repeat(500_000) } });
  await both('PUT', `/api/photos/${id}/thumbnail`, { body: { data: 'A'.repeat(1_100_000) } });
  await both('PUT', `/api/photos/${id}/thumbnail`, { body: { data: 'A'.repeat(700_000) } });

  // Folders and backups.
  await both('PUT', '/api/settings', { body: { archive_dir: '§/absent' } });
  await both('PUT', '/api/settings', { body: { archive_dir: 'relative' } });
  await both('PUT', '/api/settings', { body: { backup_dir: '§/absent' } });
  await both('PUT', '/api/settings', { body: { ap_limit: -1 } });
  await both('PUT', '/api/settings', { body: { ap_limit: 4, csv_separator: '|' } }); // refused as a whole
  await both('PUT', '/api/settings', { body: { sheet_url: 'https://example.com/x' } });
  for (const server of pair) mkdirSync(join(server.dir, 'OneDrive'));
  await both('PUT', '/api/settings', { body: { backup_dir: '§/OneDrive' } });
  await both('POST', '/api/backup', {});
  await both('GET', '/api/backups');
  await both('GET', '/api/data');
  await both('PUT', '/api/settings', { body: { backup_dir: '' } });
  for (const body of [{}, { source: 'local', name: '../registry.db' }, { source: 'x', name: 'y' }, { source: 'local', name: 'registry-20000101-000000-000.db' }]) {
    await both('POST', '/api/restore', { body });
  }
}

async function sheetCases() {
  for (const server of pair) write(server, "UPDATE settings SET value = ? WHERE key = 'sheet_url'", `http://127.0.0.1:${sheetPort}/${server.kind}/exec`);
  const send = async (mode) => {
    mock.mode = mode;
    mock.received = { node: [], rust: [] };
    await both('POST', '/api/sheet/send', {});
    same(`sheet rows sent (${mode})`, mask(mock.received.node, pair[0]), mask(mock.received.rust, pair[1]));
    await both('GET', '/api/sheet');
  };
  for (const mode of ['ok', 'key', 'denied', 'Sheet "x" missing', 'unreachable', 'denied']) await send(mode);
  await send('ok');

  // Automatic sending: several quick changes make one send; a failed change makes none.
  await both('PUT', '/api/settings', { body: { sheet_auto: '1' } });
  await sleep(2500);
  mock.received = { node: [], rust: [] };
  await both('POST', '/api/sizes', { body: { name: 'AUTO1' } });
  await both('POST', '/api/sizes', { body: { name: 'AUTO2' } });
  await sleep(2500);
  same('automatic: number of sends', mock.received.node.length, mock.received.rust.length);
  same('automatic: rows', mask(mock.received.node, pair[0]), mask(mock.received.rust, pair[1]));
  mock.received = { node: [], rust: [] };
  await both('POST', '/api/sizes', { body: { name: 'AUTO1' } }); // refused
  await both('POST', '/api/backup', {}); // not a change to the register
  await sleep(2500);
  same('automatic: nothing to send', [0, 0], [mock.received.node.length, mock.received.rust.length]);
  await both('PUT', '/api/settings', { body: { sheet_auto: '0' } });
  await sleep(2500);
  for (const server of pair) write(server, "UPDATE settings SET value = '' WHERE key = 'sheet_url'");
}

async function compareEverything(label) {
  await both('GET', '/api/data');
  for (const lang of ['ro', 'en']) await both('GET', `/api/export.csv?lang=${lang}`);
  const data = JSON.parse((await request(pair[0], 'GET', '/api/data')).raw);
  for (const p of data.photos) {
    await both('GET', `/api/photos/${p.id}/history`);
    await both('GET', `/api/photos/${p.id}/thumbnail`);
  }
  for (const p of data.prints) await both('GET', `/api/prints/${p.id}/history`);
  const [a, b] = pair.map(tables);
  for (const name of Object.keys(a)) same(`${label}: table ${name}`, a[name], b[name]);
  return { photos: data.photos.length, prints: data.prints.length };
}

/** Many requests at once must not issue a number twice or skip one. */
async function atOnce() {
  for (const server of pair) {
    const photo = JSON.parse((await request(server, 'POST', '/api/photos', { body: { title: 'Race', year: 2026, le_cap: 40 } })).raw);
    const replies = await Promise.all(
      Array.from({ length: 60 }, () => request(server, 'POST', `/api/photos/${photo.id}/prints`, { body: { kind: 'LE', size_id: 1 } })),
    );
    const numbers = replies.filter((r) => r.status === 200).map((r) => JSON.parse(r.raw)[0].number).sort((x, y) => x - y);
    same(`${server.kind}: 60 requests at once for 40 numbers`, Array.from({ length: 40 }, (_, i) => i + 1), numbers);
    same(`${server.kind}: the rest refused`, 20, replies.filter((r) => r.status === 400).length);
  }
}

/** Each program opens the other's registry and restores the other's backup. */
async function crossOver(ports) {
  const [node, rust] = pair;
  const read = async (server) => mask(JSON.parse((await request(server, 'GET', '/api/data')).raw), server);
  const content = async (server) => {
    const { photos, prints, sizes, caps } = await read(server);
    return { photos: photos.map(({ folder, ...p }) => p), prints, sizes, caps };
  };
  const before = { node: await content(node), rust: await content(rust) };
  await Promise.all(pair.map(stop));
  const swapped = [await start('node', rust.dir, ports[0]), await start('rust', node.dir, ports[1])];
  same('Node opens the registry written by Rust', before.rust, await content(swapped[0]));
  same('Rust opens the registry written by Node', before.node, await content(swapped[1]));

  const backups = [];
  for (const server of swapped) backups.push(JSON.parse((await request(server, 'POST', '/api/backup', {})).raw).file);
  const taken = [await content(swapped[0]), await content(swapped[1])];
  for (const [i, server] of swapped.entries()) {
    const name = `registry-20300101-000000-00${i}.db`;
    copyFileSync(backups[1 - i], join(server.dir, 'backups', name));
    // Added after the backup, so it has to be gone once the other one's backup is restored.
    const photo = JSON.parse((await request(server, 'POST', '/api/photos', { body: { title: 'Later', year: 2026, le_cap: 5 } })).raw);
    await request(server, 'POST', `/api/photos/${photo.id}/prints`, { body: { kind: 'LE', size_id: 1 } });
    same(`${server.kind}: something was added`, taken[i].photos.length + 1, (await content(server)).photos.length);
    const reply = await request(server, 'POST', '/api/restore', { body: { source: 'local', name } });
    same(`${server.kind} restores the other one's backup`, 200, reply.status);
    same(`${server.kind}: restored contents`, taken[1 - i], await content(server));
  }
  await Promise.all(swapped.map(stop));
}

// ----------------------------------------------------------------

try {
  for (const from of ['an empty registry', 'a version 1 registry']) {
    const dirs = ['node', 'rust'].map((kind) => join(work, `${from.split(' ')[1]}-${kind}`));
    for (const dir of dirs) {
      mkdirSync(dir);
      if (from === 'a version 1 registry') copyFileSync(join(here, 'tests', 'fixtures', 'registry-v1.db'), join(dir, 'registry.db'));
    }
    const ports = [4811, 4812];
    pair = [await start('node', dirs[0], ports[0]), await start('rust', dirs[1], ports[1])];
    const before = checks;
    if (from === 'a version 1 registry') await compareEverything('after upgrade');
    await fixedCases();
    await sheetCases();
    const ids = JSON.parse((await request(pair[0], 'GET', '/api/data')).raw);
    const known = { photos: ids.photos.map((p) => p.id), prints: ids.prints.map((p) => p.id) };
    for (let i = 0; i < randomCount; i++) await randomRequest(known);
    await sheetCases();
    const size = await compareEverything(from);

    // Restoring a backup taken in the middle gives the same registry in both.
    for (const server of pair) rmSync(join(server.dir, 'backups'), { recursive: true, force: true });
    await both('POST', '/api/backup', {});
    for (let i = 0; i < 100; i++) await randomRequest(known);
    const [name] = readdirSync(join(pair[0].dir, 'backups'));
    const [other] = readdirSync(join(pair[1].dir, 'backups'));
    const replies = [];
    for (const [i, server] of pair.entries()) {
      replies.push(summary(server, await request(server, 'POST', '/api/restore', { body: { source: 'local', name: [name, other][i] } })));
    }
    same('restore own backup', replies[0], replies[1]);
    await compareEverything('after restore');

    await atOnce();
    // Node prints to the console; the Rust program has no window and writes to server.log.
    const logged = pair.map((s) => /SyntaxError|SqliteError|TypeError/.test(s.errors()) || existsSync(join(s.dir, 'server.log')) && /JSON/.test(readFileSync(join(s.dir, 'server.log'), 'utf8')));
    same('unreadable requests are logged', logged[0], logged[1]);
    await crossOver(ports);
    console.log(`From ${from}: ${checks - before} comparisons, ${size.photos} photos, ${size.prints} prints.`);
  }
  console.log('Replies by status:', counts);
  console.log(`\n${checks} comparisons, ${differences.length} differences.`);
  for (const d of differences.slice(0, 15)) console.log(`\n- ${d.label}\n  node: ${d.node}\n  rust: ${d.rust}`);
  process.exitCode = differences.length ? 1 : 0;
} finally {
  await Promise.all([...running].map(stop));
  sheet.close();
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
