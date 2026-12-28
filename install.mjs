// Uploads all workflows to your n8n, connects them to each other, publishes them, and writes your n8n address into console.html.
// Run: node install.mjs     (Node 18 or newer. It asks for everything it needs and stores no key.)
import fs from 'node:fs'; import path from 'node:path'; import readline from 'node:readline/promises'; import { fileURLToPath } from 'node:url';
const DIR = path.dirname(fileURLToPath(import.meta.url)), rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = async (env, q, d = '') => process.env[env] ?? ((await rl.question(q + (d ? ` [${d}]` : '') + ': ')).trim() || d);
const fail = m => { console.error('\nStopped: ' + m); process.exit(1); };
const base = (await ask('N8N_URL', 'Your n8n address, for example https://n8n.example.com')).replace(/\/+$/, '');
if (!/^https?:\/\//.test(base)) fail('The address must start with https://');
if (base.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base)) fail('Use https. Passwords must not travel over plain http.');
const key = await ask('N8N_API_KEY', 'n8n API key (n8n > Settings > n8n API)');
const api = async (m, p, body) => { const r = await fetch(base + '/api/v1' + p, { method: m, headers: { 'X-N8N-API-KEY': key, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { message: t.slice(0, 200) }; } return { ok: r.ok, status: r.status, j }; };
const man = JSON.parse(fs.readFileSync(path.join(DIR, 'n8n/workflow-manifest.json'))).importOrder;
let have = [], cur = ''; do { const r = await api('GET', '/workflows?limit=100' + (cur ? '&cursor=' + cur : '')); if (!r.ok) fail(`n8n answered ${r.status}: ${r.j.message || 'check the address and key'}`); have.push(...r.j.data); cur = r.j.nextCursor; } while (cur);
const link = await ask('SHEET', 'Link to your empty Google Sheet'), sheetId = (/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/.exec(link) || /^([A-Za-z0-9_-]{20,})$/.exec(link) || [])[1];
if (!sheetId) fail('That is not a Google Sheet link. Copy it from the browser address bar.');
const TYPES = ['googleApi', 'googleSheetsOAuth2Api']; let google = null;
{ const r = await api('GET', '/credentials?limit=100'); google = r.ok ? (r.j.data || []).find(c => TYPES.includes(c.type) && c.name === 'Rashid Google Sheets') : null; }
if (google) console.log('Using your "Rashid Google Sheets" credential.');
else { const id = await ask('GOOGLE_CREDENTIAL_ID', 'ID of your Google credential in n8n (the last part of its address when it is open)'); if (!/^[A-Za-z0-9_-]{8,}$/.test(id)) fail('Create the "Rashid Google Sheets" credential in n8n first (see README.md).'); const type = await ask('GOOGLE_CREDENTIAL_TYPE', 'Its type: googleApi (service account) or googleSheetsOAuth2Api', 'googleApi'); if (!TYPES.includes(type)) fail('Unknown credential type.'); google = { id, type }; }
const creds = await api('GET', '/credentials?limit=100'), aiId = creds.ok ? ((creds.j.data || []).find(c => c.type === 'httpHeaderAuth' && c.name === 'Rashid AI key') || {}).id : null;
const map = {}, clean = w => ({ name: w.name, nodes: w.nodes, connections: w.connections, settings: w.settings });
const load = f => JSON.parse(fs.readFileSync(path.join(DIR, 'n8n/workflows', f)));
const prep = w => { let s = JSON.stringify(w).split('RASHID_SPREADSHEET_ID').join(sheetId); for (const [o, n] of Object.entries(map)) s = s.split(o).join(n); w = JSON.parse(s); for (const n of w.nodes) { if (n.credentials?.googleApi) { n.credentials = { [google.type]: { id: google.id, name: 'Rashid Google Sheets' } }; n.parameters.nodeCredentialType = google.type; } if (aiId && n.parameters?.genericAuthType === 'httpHeaderAuth') n.credentials = { httpHeaderAuth: { id: aiId, name: 'Rashid AI key' } }; } return w; };
// First pass gives every workflow its real ID, second pass connects them.
for (const m of man) { const w = load(m.file), old = have.find(x => x.name === w.name && !x.isArchived); if (old) { map[m.id] = old.id; continue; } const b = clean(prep(w)); delete b.settings.errorWorkflow; for (const n of b.nodes) if (n.type.endsWith('.executeWorkflow')) n.disabled = true; const r = await api('POST', '/workflows', b); if (!r.ok) fail(`${m.file}: ${r.status} ${r.j.message}`); map[m.id] = r.j.id; }
const report = [];
for (const m of man) {
  let r; for (let i = 0; i < 8; i++) { r = await api('PUT', '/workflows/' + map[m.id], clean(prep(load(m.file)))); if (r.ok || !/no published version/.test(r.j.message || '')) break; await new Promise(z => setTimeout(z, 1500)); } // n8n needs a moment after publishing 09
  if (!r.ok) fail(`${m.file}: ${r.status} ${r.j.message}`);
  if (/^00/.test(m.file)) { report.push([m.file, 'uploaded, not published']); continue; }
  const a = await api('POST', `/workflows/${map[m.id]}/activate`); report.push([m.file, a.ok ? 'published' : 'NOT published: ' + a.j.message]);
}
const f = path.join(DIR, 'console.html'); fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/API_BASE: '[^']*'/, `API_BASE: '${base}/webhook/rashid'`));
console.log('\n' + report.map(r => r[0].padEnd(42) + r[1]).join('\n')); console.log(`\nconsole.html now points to ${base}\n\nNext: open "Rashid 00_setup_database" in n8n, type an admin password in Settings, and click Execute workflow.\n${base}/workflow/${map[man.find(x => x.file.startsWith('00')).id]}`);
rl.close();
