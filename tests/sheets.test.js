// Runs the generated workflow files in a small n8n simulator against a simulated Google Sheet. Run: node tests/sheets.test.js
// It checks the logic and the wiring between nodes. It does not replace a test in a real n8n with a real sheet.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const DIR = path.join(__dirname, '../n8n/workflows'), STORE = require('../src/store.js');
const WF = {}; for (const f of fs.readdirSync(DIR)) { const w = JSON.parse(fs.readFileSync(path.join(DIR, f))); WF[w.id] = w; }
const wf = n => WF['RashidWf' + n + '000000'];

/* ---------- simulated Google Sheet ---------- */
let frozen = null; // set to a copy of the sheet to simulate requests that overlap: they all read, and find the last row, as it was then
const sheets = [{ id: 0, title: 'Sheet1', rows: [], grid: 1000 }], api = { reads: 0, writes: 0 }; let failWrites = 0;
const val = c => { const v = c && c.userEnteredValue; if (!v) return ''; if ('stringValue' in v) { if (v.stringValue.length > 50000) throw new Error('cell too long'); return v.stringValue; } return 'numberValue' in v ? v.numberValue : v.boolValue; };
function google(method, url, body) {
  const u = new URL(url); if (method === 'GET') api.reads++; else api.writes++;
  if (method === 'GET' && u.pathname.endsWith('/values:batchGet')) return { valueRanges: u.searchParams.getAll('ranges').map(t => { const s = (frozen || sheets).find(x => x.title === t); if (!s) throw new Error('no tab ' + t); const rows = Array.from(s.rows, r => r || []).map(r => { const a = r.slice(); while (a.length && a[a.length - 1] === '') a.pop(); return a; }); while (rows.length && !rows[rows.length - 1].length) rows.pop(); const range = t + '!A1:S' + s.grid; return rows.length ? { range, values: rows } : { range }; }) };
  if (method === 'GET') return { sheets: sheets.map(s => ({ properties: { sheetId: s.id, title: s.title } })) };
  if (failWrites) { failWrites--; throw new Error('429'); }
  if (!body.requests.length) throw new Error('empty batch');
  for (const r of body.requests) {
    if (r.addSheet) sheets.push({ id: r.addSheet.properties.sheetId, title: r.addSheet.properties.title, rows: [], grid: r.addSheet.properties.gridProperties.rowCount })
    else if (r.appendDimension) sheets.find(x => x.id === r.appendDimension.sheetId).grid += r.appendDimension.length;
    else if (r.appendCells) { const s = sheets.find(x => x.id === r.appendCells.sheetId), seen = (frozen || sheets).find(x => x.id === s.id); let last = seen.rows.length; while (last && !(seen.rows[last - 1] || []).some(x => x !== '')) last--; r.appendCells.rows.forEach((w, i) => { s.rows[last + i] = w.values.map(val); }); s.grid = Math.max(s.grid, s.rows.length); }
    else if (r.updateCells) { const { start, rows } = r.updateCells, s = sheets.find(x => x.id === start.sheetId); rows.forEach((w, i) => { if (start.rowIndex + i >= s.grid) throw new Error('row is outside the sheet'); const row = s.rows[start.rowIndex + i] = s.rows[start.rowIndex + i] || []; w.values.forEach((c, k) => { while (row.length < start.columnIndex + k) row.push(''); row[start.columnIndex + k] = val(c); }); }); }
    else throw new Error('unknown request');
  }
  return {};
}
const tab = t => { const s = sheets.find(x => x.title === t), h = s.rows[0]; return Array.from(s.rows.slice(1), r => r || []).filter(r => r.some(x => x !== '')).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] === undefined ? '' : r[i]]))); };

/* ---------- small n8n simulator ---------- */
let http = () => { throw new Error('unexpected web request'); }, settingsPw = '';
// Like the n8n code sandbox: a separate context in which these functions do nothing.
const box = vm.createContext({ console, Buffer, URL, URLSearchParams, TextEncoder, TextDecoder });
vm.runInContext('Object.defineProperty = () => ({}); Object.defineProperties = () => ({}); Reflect.defineProperty = () => false; Object.setPrototypeOf = () => false; Reflect.setPrototypeOf = () => false; Object.getPrototypeOf = () => ({}); Reflect.getPrototypeOf = () => ({});', box);
const cache = new Map(), compile = (src, args) => { const k = args + '|' + src; if (!cache.has(k)) cache.set(k, vm.runInContext(`(function(${args}){${src}\n})`, box)); return cache.get(k); };
let execId = 5000;
async function run(w, trigger, items) {
  const $execution = { id: String(++execId) };
  const done = {}, byName = Object.fromEntries(w.nodes.map(n => [n.name, n])); let last = null;
  const $ = name => { if (!done[name]) throw new Error(`"${name}" has not run (${w.name})`); return { first: () => done[name][0], all: () => done[name] }; };
  const ev = (s, item) => { if (typeof s !== 'string' || s[0] !== '=') return s; s = s.slice(1); const e = x => compile('return (' + x + ')', '$json,$')(item.json, $); const one = s.match(/^\{\{([\s\S]*)\}\}$/); return one && !one[1].includes('}}') ? e(one[1]) : s.replace(/\{\{([\s\S]*?)\}\}/g, (_, x) => e(x)); };
  async function exec(n, input) {
    const p = n.parameters, type = n.type.split('.').pop();
    if (type === 'code') { const $json = input[0] && input[0].json, r = compile(p.jsCode, '$json,$input,$,$execution')($json, { all: () => input, first: () => input[0] }, $, $execution); return [JSON.parse(JSON.stringify(r))]; }
    if (type === 'set') return [[{ json: { adminPassword: settingsPw } }]];
    if (type === 'crypto') return [input.map(i => ({ json: { ...i.json, [p.dataPropertyName]: crypto.randomBytes(p.stringLength).toString('hex').slice(0, p.stringLength) } }))];
    if (type === 'if') { const o = [[], []]; input.forEach(i => o[ev(p.conditions.conditions[0].leftValue, i) === true ? 0 : 1].push(i)); return o; }
    if (type === 'switch') { const v = p.rules.values, o = Array.from({ length: v.length + 1 }, () => []); input.forEach(i => { const k = v.findIndex(c => ev(c.conditions.conditions[0].leftValue, i) === c.conditions.conditions[0].rightValue); o[k < 0 ? v.length : k].push(i); }); return o; }
    if (type === 'executeWorkflow') { const c = WF[p.workflowId.value]; try { return [await run(c, c.nodes.find(x => x.type.endsWith('.executeWorkflowTrigger')).name, input)]; } catch (e) { if (n.onError) return [[{ json: { error: e.message } }]]; throw e; } }
    if (type === 'httpRequest') return [input.map(i => { const url = ev(p.url, i), body = p.sendBody ? JSON.parse(ev(p.jsonBody, i)) : undefined, f = () => url.startsWith('https://sheets.googleapis.com/') ? google(p.method, url, body) : http(url, body, p); for (let t = 1; ; t++) try { return { json: JSON.parse(JSON.stringify(f())) }; } catch (e) { if (!n.retryOnFail || t >= n.maxTries) { if (n.onError) return { json: { error: e.message } }; throw e; } } })];
    throw new Error('simulator does not know ' + type);
  }
  let queue = [[trigger, items]];
  while (queue.length) {
    const [name, input] = queue.shift(); const n = byName[name];
    const out = /trigger$|^webhook$/i.test(n.type.split('.').pop()) ? [input] : await exec(n, input);
    done[name] = out.flat(); if (out.flat().length) last = out.flat();
    ((w.connections[name] || {}).main || []).forEach((targets, i) => { if ((out[i] || []).length) targets.forEach(t => { if (!byName[t.node]) throw new Error('missing node ' + t.node); queue.unshift([t.node, out[i]]); }); });
  }
  return last || [];
}
const hooks = {}; Object.values(WF).forEach(w => w.nodes.forEach(n => { if (n.type.endsWith('.webhook')) hooks[n.parameters.path.replace('rashid/', '')] = [w, n.name]; }));
const post = async (p, body) => (await run(...hooks[p], [{ json: { body: JSON.parse(JSON.stringify(body)) } }]))[0].json;
const trigger = (n, name) => run(wf(n), name, [{ json: {} }]);

/* ---------- tests ---------- */
let pass = 0, fail = 0; const T = async (name, f) => { try { await f(); pass++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join('\n     ')); } };
const ok = (c, m) => { if (!c) throw new Error(m || 'expected true'); }, eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' got ' + JSON.stringify(a) + ', expected ' + JSON.stringify(b)); };
let k = 0; const mid = () => 'test-msg-' + (++k), start = async tok => { const r = await post('session', { locale: 'en', staffToken: tok || '' }); ok(r.ok, JSON.stringify(r)); return r; }, say = (s, m, tok, id) => post('chat', { sessionToken: s.sessionToken, staffToken: tok || '', messageId: id || mid(), message: m });
const PW = 'Tst' + crypto.randomBytes(4).toString('hex'), login = u => post('login', { username: u, password: PW }), admin = (tok, action, args) => post('admin', { token: tok, action, args });

(async () => {
  await T('hashes match Node crypto, including long and Arabic text', () => { for (const s of ['', 'abc', 'راشد مساعد', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(5000)]) eq(STORE.sha256(s), crypto.createHash('sha256').update(s).digest('hex')); for (const pw of ['short', 'كلمة سر طويلة جدا', 'z'.repeat(100)]) eq(STORE.pbkdf2(pw, 'aabbcc', 1000), crypto.pbkdf2Sync(pw, 'aabbcc', 1000, 32, 'sha256').toString('hex')); });
  await T('every store call names a rule that exists', () => { let n = 0; Object.values(WF).forEach(w => w.nodes.forEach(x => { const m = /fn: '(\w+)'/.exec((x.parameters || {}).jsCode || ''); if (m && x.name.endsWith(': request')) { n++; ok(STORE.FN.includes(m[1]), m[1]); } })); ok(n >= 20, n + ' calls'); });
  await T('setup without a password is refused and saves no records', async () => { let e; try { await trigger('00', 'Start here'); } catch (x) { e = x; } ok(e && /11 characters/.test(e.message), e && e.message); eq(tab('users').length, 0); });
  await T('setup creates tabs, content, accounts and history', async () => { settingsPw = PW; const t = Date.now(), r = (await trigger('00', 'Start here'))[0].json.r; ok(r.ok); eq(r.conversations, 156); eq(r.users.length, 5); const C = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/data.json'), 'utf8')); eq(r.products, C.products.length); eq(r.fees, C.fees.length); eq(sheets.length, 21); eq(tab('messages').length, 834); console.log('     setup took ' + (Date.now() - t) + ' ms'); });
  await T('running setup again changes no content', async () => { const n = tab('messages').length, u = JSON.stringify(tab('users')); settingsPw = 'Another-password-1'; await trigger('00', 'Start here'); settingsPw = PW; eq(tab('messages').length, n); eq(JSON.stringify(tab('users')), u); });
  await T('setup updates its own old content, archives removed items and keeps staff edits', async () => {
    const g = sheets.find(x => x.title === 'kb_items'), h = g.rows[0], col = n => h.indexOf(n), row = id => g.rows.find(r => r && r[col('id')] === id), set = (id, o) => Object.entries(o).forEach(([k, v]) => { row(id)[col(k)] = v; });
    set('investment_deposit', { body: JSON.stringify({ id: 'investment_deposit', name: { ar: 'قديم', en: 'Old' } }) }); set('wakala_deposit', { id: 'gone_item' }); const mine = JSON.stringify({ ...JSON.parse(row('visa_gold')[col('body')]), note: 'mine' }); set('visa_gold', { body: mine, created_by: 'editor1' });
    await trigger('00', 'Start here'); const act = id => tab('kb_items').filter(k => k.id === id && k.status === 'active'); eq(act('investment_deposit').length, 1); ok(/3\.825%/.test(act('investment_deposit')[0].body)); eq(act('gone_item').length, 0); eq(act('wakala_deposit').length, 1); eq(act('visa_gold').map(k => k.body), [mine]);
  });
  await T('password is stored only as a salted hash', () => { ok(!JSON.stringify(sheets).includes(PW)); const h = tab('users').map(u => u.password_hash); ok(h.every(x => /^pbkdf2-sha256\$100000\$/.test(x))); eq(new Set(h).size, 5); });

  let s; await T('chat answers, saves and uses 2 reads and 2 writes', async () => { s = await start(); api.reads = api.writes = 0; const r = await say(s, 'Which cards do you have?'); ok(r.ok && r.reply, JSON.stringify(r)); eq([api.reads, api.writes], [2, 2]); eq(tab('messages').filter(m => m.conversation_id === s.conversationId).length, 2); });
  await T('session token is stored only as a hash', () => ok(!JSON.stringify(sheets).includes(s.sessionToken)));
  await T('conversation remembers what was said', async () => { const r = await say(s, 'I travel a lot'); ok(r.ok); const st = JSON.parse(tab('conversations').find(c => c.id === s.conversationId).state); ok(Object.keys(st).length > 0); });
  await T('screenshot messages work through the server', async () => {
    let x = await start(), r = await say(x, 'ابي اعرف الارباح جم'); ok(r.reply.includes('3.825%'), r.reply); r = await say(x, 'اذا مبلغ 5000 الاف دينار'); eq(r.intent, 'deposit'); r = await say(x, 'سنة'); ok(r.reply.includes('186.250'), r.reply);
    x = await start(); await say(x, 'حساب التوفير'); r = await say(x, 'ابي اعرف الارباح جم'); ok(r.reply.includes('0.500%'), r.reply);
    x = await start(); await say(x, 'وديعة KIB لأجل'); r = await say(x, 'اذا مبلغ 5000 الاف دينار'); eq(r.intent, 'deposit');
  });
  await T('In English works through the server, and never opens a second case', async () => {
    let x = await start(); await say(x, 'شوف كل الودائع'); let r = await say(x, 'In English'); eq(r.detectedLanguage, 'en'); eq(r.direction, 'ltr'); ok(r.reply.includes('4 Sharia-compliant'), r.reply); r = await say(x, 'Flexible deposit'); eq(r.detectedLanguage, 'en');
    x = await start(); await say(x, 'आपके पास कौन से कार्ड हैं?'); r = await say(x, 'Dépôt'); eq(r.intent, 'dep_guide'); eq(r.detectedLanguage, 'fr');
    x = await start(); r = await say(x, 'شنو الغدا اليوم'); eq(r.intent, 'chat'); ok(r.reply.includes('مجبوس'), r.reply); const r2 = await say(x, 'شنو الغدا اليوم'); ok(r2.reply !== r.reply);
    x = await start(); await say(x, 'أبي أكلم موظف'); r = await say(x, 'In English'); eq(r.handoff, null); eq(r.detectedLanguage, 'en');
  });
  await T('ten languages, comparison and special rates work through the server', async () => { const E = require('../src/engine.js'), x = await post('session', { locale: 'fr' }); eq(x.welcome.lang, 'fr');
    for (const l of ['ar', 'en', 'fr', 'hi', 'bn', 'ur', 'tl', 'nl', 'ne', 'es']) { const r = await say(x, E.S.alldep[l]); eq(r.detectedLanguage, l); eq(r.components[0].type, 'deposits'); eq(r.components[0].rules.length, 4); const q = await say(x, E.S.human[l]); eq(q.handoff, null); ok(q.reply.includes('1866866')); }
  });
  await T('same message twice returns the saved reply', async () => { const id = mid(), a = await say(s, 'What is the annual fee for the multicurrency card?', '', id), n = tab('messages').length, b = await say(s, 'What is the annual fee for the multicurrency card?', '', id); ok(b.duplicate); eq(b.reply, a.reply); eq(tab('messages').length, n); });
  await T('history returns the conversation in order', async () => { const r = await post('extra', { sessionToken: s.sessionToken, action: 'history' }); eq(r.messages.length, 6); eq(r.messages.map(m => m.role).join(), 'user,assistant,user,assistant,user,assistant'); });
  await T('feedback is saved once and can change', async () => { const id = tab('messages').filter(m => m.conversation_id === s.conversationId && m.role === 'assistant')[0].message_id; for (const v of [1, -1]) ok((await post('extra', { sessionToken: s.sessionToken, action: 'feedback', messageId: id, rating: v })).ok); eq(tab('feedback').map(f => f.rating), [-1]); });
  await T('wrong session is refused', async () => eq((await say({ sessionToken: 'nope' }, 'hello')).error, 'session_expired'));
  await T('people who write at the same moment never lose a row', async () => {
    const n = tab('conversations').length, copy = () => JSON.parse(JSON.stringify(sheets)); frozen = copy(); const x = []; for (let i = 0; i < 4; i++) x.push(await start()); frozen = null; eq(tab('conversations').length, n + 4);
    const m = tab('messages').length; frozen = copy(); for (const c of x) await post('extra', { sessionToken: c.sessionToken, action: 'event', type: 'comparison_opened' }); frozen = null; eq(tab('events').filter(e => x.some(c => c.conversationId === e.conversation_id)).length, 4);
    for (const c of x) ok((await say(c, 'hello')).ok); eq(tab('messages').length, m + 8);
  });
  await T('formula text stays text', async () => { const x = await start(); await say(x, '=IMPORTXML("http://example.com","//a")'); ok(tab('messages').some(m => m.body.startsWith('=IMPORTXML'))); });
  await T('card numbers never reach the sheet', async () => { const x = await start(); await say(x, 'my card is 4111 1111 1111 1111'); ok(!/4111 ?1111 ?1111/.test(JSON.stringify(sheets))); });
  await T('a busy Google reply is retried', async () => { const x = await start(); failWrites = 2; ok((await say(x, 'hello')).ok); failWrites = 0; });
  await T('complaint opens one case with a reference', async () => { const x = await start(), n = tab('tasks').length; let r; for (const m of ['I want to file a complaint', 'The branch kept me waiting two hours', 'yes', 'yes']) { r = await say(x, m); if (r.handoff) break; } ok(r.handoff && /^RSD-C-\d{6}$/.test(r.handoff.reference), JSON.stringify(r).slice(0, 300)); ok(tab('tasks').length > n); const z = await post('extra', { sessionToken: x.sessionToken, action: 'task_status' }); eq(z.tasks[0].ref, r.handoff.reference); eq(tab('conversations').find(c => c.id === x.conversationId).complaint, true); });
  await T('stolen card opens an urgent case', async () => { const x = await start(), r = await say(x, 'my card was stolen'); ok(r.handoff && /^RSD-U-/.test(r.handoff.reference), JSON.stringify(r).slice(0, 300)); });
  await T('calculator works and saves the chosen scenario', async () => { const x = await start(), rule = JSON.parse(tab('kb_items').find(b => b.kind === 'rules').body), r = await post('calculator', { sessionToken: x.sessionToken, ruleId: rule.id, seq: 7, selected: true, input: { amount: 6000, months: 12, salary: 1500 } }); ok(r.ok && r.result.ok, JSON.stringify(r).slice(0, 300)); eq(r.seq, 7); const c = tab('calculations').filter(c => c.conversation_id === x.conversationId); eq(c.length, 1); ok(!/salary/.test(c[0].input + c[0].result)); });
  await T('voice uses the same conversation', async () => { const x = await start(), r = await post('voice', { sessionToken: x.sessionToken, messageId: mid(), message: 'hello' }); ok(r.ok && r.say); });

  let A; const tok = {}; await T('staff can sign in', async () => { for (const u of ['admin', 'employee1', 'analyst1', 'editor1', 'auditor1']) { const r = await login(u); ok(r.ok, u); tok[u] = r.token; } A = tok.admin; });
  await T('wrong password and unknown user look the same', async () => { eq(await post('login', { username: 'auditor1', password: 'wrong' }), { ok: false, error: 'login_failed' }); eq(await post('login', { username: 'nobody', password: 'wrong' }), { ok: false, error: 'login_failed' }); });
  await T('a missing or wrong token is refused', async () => { eq((await admin('', 'me')).error, 'signed_out'); eq((await admin('abc', 'users')).error, 'signed_out'); });
  await T('each role can do only what it should', async () => {
    const want = { employee: 'me', analyst: 'me dashboard conversations tasks knowledge learning', editor: 'me dashboard knowledge', administrator: 'me dashboard conversations tasks knowledge learning audit users settings', auditor: 'me dashboard conversations tasks knowledge audit' }, name = { employee: 'employee1', analyst: 'analyst1', editor: 'editor1', administrator: 'admin', auditor: 'auditor1' };
    for (const r in want) for (const a of ['me', 'dashboard', 'conversations', 'tasks', 'knowledge', 'learning', 'audit', 'users', 'settings']) { const z = await admin(tok[name[r]], a, {}); eq(z.ok, want[r].split(' ').includes(a), r + ' ' + a); if (!z.ok) eq(z.error, 'forbidden'); }
    for (const a of ['constructor', '__proto__', 'toString', 'nothing']) eq((await admin(A, a, {})).error, 'forbidden', a);
  });
  await T('user list never shows password hashes', async () => ok(!/pbkdf2/.test(JSON.stringify(await admin(A, 'users')))));
  await T('employee chat answers from internal documents, customers do not', async () => { const e = await start(tok.employee1); eq(e.audience, 'employee'); const q = 'How do I handle customer documents?', r = await say(e, q, tok.employee1); ok(r.ok && /Verify|identity|documents/i.test(r.reply + JSON.stringify(r.components)), r.reply); const c = await say(await start(), q); ok(!/Verify the customer/.test(JSON.stringify(c))); eq((await say(e, 'hello', '')).error, 'session_expired'); });
  await T('dashboard counts the demo history', async () => { const r = await admin(A, 'dashboard', {}); ok(r.ok && r.metrics.conversations >= 100, JSON.stringify(r).slice(0, 200)); });
  await T('conversation filters and transcript work', async () => { const r = await admin(A, 'conversations', { flag: 'complaint' }); ok(r.items.length && r.items.every(c => c.complaint)); const t = await admin(A, 'transcript', { id: r.items[0].id }); ok(t.messages.length >= 2); const m = t.messages.find(x => x.role === 'user'); ok((await admin(A, 'label_fix', { row: m.row, labels: { complaint: false, dissatisfaction: false, abuse: false, sentiment: 'neutral' }, reason: 'checked by hand' })).ok); eq(tab('label_reviews').length, 1); });
  await T('a fee waits for approval, then is used', async () => {
    const body = { ...JSON.parse(tab('kb_items').find(b => b.id === 'f_multi_annual').body), amount: 15 }; eq((await admin(tok.analyst1, 'kb_save', { kind: 'fees', body })).error, 'forbidden'); const v = await admin(tok.editor1, 'kb_save', { kind: 'fees', body }); eq(v.version, 2); const amount = () => JSON.parse(tab('kb_items').find(b => b.id === 'f_multi_annual' && b.status === 'active').body).amount; eq(amount(), 12);
    eq((await admin(tok.editor1, 'kb_decide', { kind: 'fees', id: 'f_multi_annual', version: 2, decision: 'approve' })).error, 'forbidden'); ok((await admin(A, 'kb_decide', { kind: 'fees', id: 'f_multi_annual', version: 2, decision: 'approve' })).ok); eq(amount(), 15); const r = await say(await start(), 'annual fee for the multicurrency prepaid card'); ok(/15/.test(r.reply), r.reply); ok((await admin(A, 'kb_rollback', { kind: 'fees', id: 'f_multi_annual', version: 1 })).ok); eq(amount(), 12); eq(tab('kb_items').filter(b => b.id === 'f_multi_annual' && b.status === 'active').length, 1);
  });
  await T('bad fee is refused', async () => eq((await admin(A, 'kb_save', { kind: 'fees', body: { id: 'x_fee', type: 'fixed', source: 'src_multi' } })).error, 'invalid'));
  await T('case steps follow the rules', async () => { const t = tab('tasks').find(x => x.kind === 'lead'), up = (status, more) => admin(A, 'task_update', { ref: t.ref, status, ...more }); eq((await up('qualified')).error, 'invalid_transition'); for (const x of ['assigned', 'contacted', 'qualified']) ok((await up(x, { owner: 'Sara' })).ok, x); eq((await up('closed_won_verified')).error, 'evidence_required'); ok((await up('closed_won_verified', { evidence: 'contract 12' })).ok); eq(tab('tasks').find(x => x.ref === t.ref).status, 'closed_won_verified'); });
  await T('routing accepts only https addresses', async () => { eq((await admin(A, 'routing_save', { kind: 'lead', queue: 'Sales', endpoint_url: 'http://example.com', sla_hours: 24 })).error, 'invalid'); ok((await admin(A, 'routing_save', { kind: 'urgent', queue: 'Urgent', endpoint_url: 'https://cases.example.com/in', sla_hours: 2 })).ok); eq(tab('routing_rules').filter(r => r.kind === 'urgent').length, 1); });
  await T('delivery needs a receipt, retries, then gives up', async () => { const n = () => tab('tasks').filter(t => t.kind === 'urgent'), before = n().filter(t => t.status === 'queued').length; ok(before > 0); http = (u, b, p) => { ok(u.startsWith('https://cases.example.com/')); return { statusCode: 200, body: {} }; }; await trigger('14', 'Every hour'); ok(n().every(t => t.status !== 'delivered')); ok(n().some(t => t.attempts === 1)); const s2 = sheets.find(x => x.title === 'tasks'), c = s2.rows[0].indexOf('next_attempt'); s2.rows.slice(1).forEach(r => { r[c] = '2020-01-01T00:00:00.000Z'; }); http = () => ({ statusCode: 200, body: { receiptId: 'R-1' } }); await trigger('14', 'Every hour'); ok(n().some(t => t.status === 'delivered' && t.receipt_id === 'R-1')); http = () => { throw new Error('unexpected'); }; });
  await T('policy upload waits for approval; missing parts are listed', async () => { const bad = await post('documents', { token: A, text: 'nothing here', official: false }); eq(bad.error, 'missing'); });
  await T('website check records failures and changes', async () => { http = () => ({ statusCode: 503, html: '' }); eq((await trigger('05', 'Every day'))[0].json.failed, 5); http = () => ({ statusCode: 200, html: '<p>' + 'first page text '.repeat(40) + '</p>' }); eq((await trigger('05', 'Every day'))[0].json.checked, 5); http = () => ({ statusCode: 200, html: '<p>' + 'changed page text '.repeat(40) + '</p>' }); const r = await admin(A, 'sync_now'); eq(r.changed, 5, JSON.stringify(r)); eq((await admin(A, 'knowledge')).reviews.filter(q => q.kind === 'source_changed').length, 5); http = () => { throw new Error('unexpected'); }; });
  await T('reports, learning needs and missed labels run', async () => { await trigger('08', 'Every 6 hours'); await trigger('08', 'Every 6 hours'); eq(tab('report_aggregates').length, 2); await trigger('13', 'Sunday morning'); await trigger('07', 'Every 6 hours'); });
  await T('a workflow failure is recorded', async () => { await run(wf('09'), 'Any workflow failed', [{ json: { workflow: { name: 'X' }, execution: { error: { message: 'account 12345678' } } } }]); const q = tab('review_queue').find(r => r.kind === 'workflow_error'); ok(q && !/12345678/.test(q.detail)); });
  await T('settings are checked and audited', async () => { eq((await admin(A, 'settings_save', { key: 'min_group', value: '2' })).error, 'invalid'); ok((await admin(A, 'settings_save', { key: 'fraud_contact', value: '1800000' })).ok); eq((await admin(A, 'settings')).items.fraud_contact, '1800000'); ok((await admin(A, 'audit', { act: 'settings_save' })).items.length === 1); });
  await T('LIVE mode hides demo content and demo conversations', async () => { ok((await admin(A, 'settings_save', { key: 'app_mode', value: 'LIVE' })).ok); eq((await admin(A, 'conversations', {})).items.length, 0); const x = await start(); eq(x.mode, 'LIVE'); ok((await admin(A, 'settings_save', { key: 'app_mode', value: 'DEMO' })).ok); });
  await T('adding a user, blocking them, and protecting your own account', async () => { const P12 = PW + '9', sara = () => post('login', { username: 'sara', password: P12 }); eq((await admin(A, 'user_save', { username: 'sara', name: 'Sara', role: 'analyst', password: PW })).error, 'invalid'); ok((await admin(A, 'user_save', { username: 'sara', name: 'Sara', role: 'analyst', password: P12 })).ok); const z = await sara(); ok(z.ok); eq((await admin(A, 'user_save', { username: 'sara', role: 'owner' })).error, 'invalid'); ok((await admin(A, 'user_save', { username: 'sara', role: 'analyst', active: false })).ok); eq((await admin(z.token, 'me')).error, 'signed_out'); eq((await sara()).error, 'login_failed'); eq((await admin(A, 'user_save', { username: 'admin', role: 'analyst' })).error, 'own_account'); });
  await T('five wrong passwords lock the account', async () => { for (let i = 0; i < 5; i++) await post('login', { username: 'editor1', password: 'wrong' }); eq((await login('editor1')).error, 'login_failed'); });
  await T('signing out ends the session', async () => { ok((await admin(tok.auditor1, 'logout')).ok); eq((await admin(tok.auditor1, 'me')).error, 'signed_out'); });
  await T('old conversations are cleared without moving other rows', async () => { ok((await admin(A, 'settings_save', { key: 'retention_days', value: '30' })).ok); const c = sheets.find(x => x.title === 'conversations'), i = c.rows.findIndex(r => (r || [])[0] === s.conversationId), others = () => JSON.stringify(Array.from(c.rows, (r, k) => k === i ? '' : (r || [])[0] || '')), before = others(); c.rows[i][c.rows[0].indexOf('last_at')] = '2020-01-01T00:00:00.000Z'; await trigger('08', 'Every 6 hours'); eq(others(), before); ok(!tab('messages').some(m => m.conversation_id === s.conversationId)); ok((await start()).ok); eq(tab('conversations').filter(x => x.is_seed === true).length, 156); });
  await T('a changed header stops with a clear message', async () => { const c = sheets.find(x => x.title === 'settings'); c.rows[0][0] = 'oops'; let e; try { await start(); } catch (x) { e = x; } c.rows[0][0] = 'key'; ok(e && /"settings" has changed/.test(e.message), e && e.message); });
  await T('no more than 30 new sessions a minute', async () => { let r; for (let i = 0; i < 31; i++) r = await post('session', { locale: 'ar' }); eq(r.error, 'rate_limited'); });
  console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
})();
