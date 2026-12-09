// Prüft die Erreichbarkeit der Website und schreibt die Ergebnisse nach data/.
// Läuft alle 15 Minuten in GitHub Actions (.github/workflows/monitor.yml).
//
//   SITE_URL=https://syc.llc node scripts/check.mjs
//
// Ausgaben für den Workflow (GITHUB_OUTPUT): state, previous, ssl_days, detail
import { readFileSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from 'node:fs';
import tls from 'node:tls';
import net from 'node:net';

const SITE = (process.env.SITE_URL || '').replace(/\/+$/, '');
const KEEP_CHECKS = 96;  // 24 Stunden bei 15-Minuten-Takt
const KEEP_DAYS = 90;

const read = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
const write = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const output = (key, value) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${String(value).replace(/\n/g, ' ')}\n`);
  console.log(`${key}: ${value}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

mkdirSync('data', { recursive: true });
const status = read('data/status.json', { site: SITE, current: null, checks: [] });
const daily = read('data/daily.json', {});
const previous = status.current?.state ?? 'unknown';
const now = new Date();

// Seite noch nicht live – nur beim ersten Mal schreiben, sonst gäbe es alle 15 Minuten einen leeren Commit
if (!SITE) {
  if (previous === 'pending') {
    output('state', 'pending');
    output('previous', previous);
    output('ssl_days', '');
    output('detail', 'SITE_URL ist noch nicht gesetzt.');
    process.exit(0);
  }
  status.site = null;
  status.current = { state: 'pending', since: status.current?.since ?? now.toISOString(), checked: now.toISOString() };
  write('data/status.json', status);
  output('state', 'pending');
  output('previous', previous);
  output('ssl_days', '');
  output('detail', 'SITE_URL ist noch nicht gesetzt.');
  process.exit(0);
}

async function probe(path, accept) {
  const started = performance.now();
  try {
    const res = await fetch(SITE + path, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'syc-status-monitor (+github actions)' },
    });
    return { ok: accept(res.status), code: res.status, ms: Math.round(performance.now() - started) };
  } catch (e) {
    const code = e.cause?.code || e.cause?.errors?.[0]?.code || '';
    const reasons = {
      ECONNREFUSED: 'Verbindung abgelehnt (Server antwortet nicht)',
      ENOTFOUND: 'Domain nicht gefunden (DNS-Problem)',
      EAI_AGAIN: 'DNS vorübergehend nicht erreichbar',
      ECONNRESET: 'Verbindung abgebrochen',
      EHOSTUNREACH: 'Server nicht erreichbar',
      CERT_HAS_EXPIRED: 'SSL-Zertifikat abgelaufen',
      ERR_TLS_CERT_ALTNAME_INVALID: 'SSL-Zertifikat passt nicht zur Domain',
      DEPTH_ZERO_SELF_SIGNED_CERT: 'SSL-Zertifikat nicht vertrauenswürdig',
      UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'SSL-Zertifikat nicht vertrauenswürdig',
    };
    const reason = e.name === 'TimeoutError' ? 'Zeitüberschreitung (keine Antwort in 15 s)'
      : reasons[code] ?? (code ? `${e.message} (${code})` : e.message);
    return { ok: false, code: 0, ms: null, error: reason };
  }
}

// Restlaufzeit des SSL-Zertifikats in Tagen (null, wenn nicht ermittelbar – nie ein Absturz)
function sslDays(url) {
  return new Promise(resolve => {
    try {
      const { hostname, port } = new URL(url);
      const options = { host: hostname, port: Number(port) || 443, timeout: 10000 };
      if (!net.isIP(hostname)) options.servername = hostname;  // SNI nur bei Domainnamen erlaubt
      const socket = tls.connect(options, () => {
        const cert = socket.getPeerCertificate();
        socket.end();
        resolve(cert?.valid_to ? Math.floor((new Date(cert.valid_to) - Date.now()) / 86400000) : null);
      });
      socket.on('error', () => resolve(null));
      socket.on('timeout', () => { socket.destroy(); resolve(null); });
    } catch {
      resolve(null);
    }
  });
}

async function run() {
  // Startseite (leitet bei aktivem Passwortschutz auf /zugang um) + Impressum (immer öffentlich)
  const once = async () => Promise.all([
    probe('/', s => s >= 200 && s < 400),
    probe('/impressum', s => s === 200),
  ]);
  let [home, imprint] = await once();
  if (!home.ok || !imprint.ok) {          // einmal nachprüfen, um Fehlalarme zu vermeiden
    await sleep(30000);
    [home, imprint] = await once();
  }
  return { home, imprint };
}

const { home, imprint } = await run();
const up = home.ok && imprint.ok;
const ssl = SITE.startsWith('https://') ? await sslDays(SITE) : null;
const state = up ? 'up' : 'down';

let detail = 'Alles in Ordnung.';
if (!home.ok) detail = `Startseite: ${home.error ?? 'HTTP ' + home.code}`;
else if (!imprint.ok) detail = `Impressum: ${imprint.error ?? 'HTTP ' + imprint.code}`;

status.site = SITE;
status.current = {
  state,
  since: previous === state && status.current?.since ? status.current.since : now.toISOString(),
  checked: now.toISOString(),
  ms: home.ms,
  code: home.code,
  ssl_days: ssl,
  detail,
};
status.checks = [...status.checks, { t: now.toISOString(), up, ms: home.ms }].slice(-KEEP_CHECKS);
write('data/status.json', status);

// Tagesstatistik (Zeitzone Wien)
const day = now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Vienna' }); // JJJJ-MM-TT
const d = daily[day] ?? { checks: 0, up: 0, msSum: 0, msCount: 0 };
d.checks += 1;
if (up) d.up += 1;
if (home.ms != null) { d.msSum += home.ms; d.msCount += 1; }
daily[day] = d;
const days = Object.keys(daily).sort().slice(-KEEP_DAYS);
write('data/daily.json', Object.fromEntries(days.map(k => [k, daily[k]])));

output('state', state);
output('previous', previous);
output('ssl_days', ssl ?? '');
output('detail', detail);
