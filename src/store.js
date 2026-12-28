/* Rashid store: the database rules, running on Google Sheets. One tab per table, one row per record.
   Reads load whole tabs; writes go to exact rows, sent as one atomic batchUpdate. Rows are never moved.
   Google can put two appends that overlap on the same row, so new rows are not appended: each n8n execution has its own set of
   rows (every LANES-th one), and executions that overlap can never choose the same row. Tabs therefore contain blank rows. */
var STORE = (function () {
  'use strict';

  /* ---------- tables: s text, n number, b yes/no, t time (ISO), j JSON ---------- */
  var DEF = {
    settings: 'key:s value:s updated_at:t',
    users: 'id:n username:s display_name:s password_hash:s role:s team:s active:b failed:n locked_until:t is_demo:b created_at:t',
    staff_sessions: 'token_hash:s user_id:n created_at:t expires_at:t revoked:b',
    sources: 'id:s title:s url:s published:s kind:s last_checked:t last_success:t last_changed:t content_hash:s last_error:s version:n',
    source_versions: 'id:n source_id:s version:n content_hash:s snapshot:s created_at:t',
    kb_items: 'kind:s id:s version:n body:j is_demo:b audience:s status:s created_by:s created_at:t approved_by:s approved_at:t',
    review_queue: 'id:n kind:s ref:s detail:j status:s created_at:t resolved_by:s resolved_at:t',
    conversations: 'id:s token_hash:s audience:s user_id:n staff_ref:s team:s mode:s is_seed:b lang:s state:j topics:j sentiment:s dissatisfaction:b complaint:b abuse:b busy_until:t created_at:t last_at:t expires_at:t',
    messages: 'id:n conversation_id:s message_id:s role:s body:s response:j labels:j topic:s analysed_at:t created_at:t',
    events: 'id:n conversation_id:s message_id:s type:s product_id:s data:j created_at:t',
    feedback: 'id:n conversation_id:s message_id:s rating:n created_at:t',
    label_reviews: 'id:n message_row:n before:j after:j reason:s reviewer:s created_at:t',
    qa_reviews: 'id:n conversation_id:s rubric:j reason:s reviewer:s created_at:t',
    calculations: 'id:n conversation_id:s rule_id:s rule_version:s input:j result:j selected:b created_at:t',
    report_aggregates: 'day:s mode:s body:j computed_at:t',
    routing_rules: 'kind:s product_id:s queue:s endpoint_url:s sla_hours:n',
    tasks: 'id:n ref:s kind:s queue:s conversation_id:s product_id:s summary:s detail:j status:s owner:s idem_key:s receipt_id:s attempts:n next_attempt:t due_at:t breached:b is_demo:b created_at:t updated_at:t',
    consent_records: 'id:n task_ref:s conversation_id:s scope:s granted_at:t',
    delivery_attempts: 'id:n task_id:n ok:b http_status:n detail:s created_at:t',
    audit_events: 'id:n at:t actor:s role:s action:s target:s ok:b detail:j'
  };
  var TABLES = {}, SHEET_ID = {}, NAMES = Object.keys(DEF);
  NAMES.forEach(function (t, i) { SHEET_ID[t] = 9101 + i; TABLES[t] = DEF[t].split(' ').map(function (c) { var p = c.split(':'); return { name: p[0], type: p[1] }; }); });

  /* ---------- hashing ---------- */
  var K = [], H0 = [];
  (function () {
    var n = 2, f = function (x) { return ((x - Math.floor(x)) * 4294967296) | 0; };
    while (K.length < 64) { var prime = true; for (var i = 2; i * i <= n; i++) if (n % i === 0) { prime = false; break; } if (prime) { if (H0.length < 8) H0.push(f(Math.pow(n, 1 / 2))); K.push(f(Math.pow(n, 1 / 3))); } n++; }
    K = Int32Array.from(K);
  })();
  var W = new Int32Array(64);
  function compress(h, w) {
    var i, a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], q = h[7];
    for (i = 0; i < 16; i++) W[i] = w[i];
    for (i = 16; i < 64; i++) { var x = W[i - 15], y = W[i - 2]; W[i] = (W[i - 16] + ((x >>> 7 | x << 25) ^ (x >>> 18 | x << 14) ^ x >>> 3) + W[i - 7] + ((y >>> 17 | y << 15) ^ (y >>> 19 | y << 13) ^ y >>> 10)) | 0; }
    for (i = 0; i < 64; i++) {
      var t1 = (q + ((e >>> 6 | e << 26) ^ (e >>> 11 | e << 21) ^ (e >>> 25 | e << 7)) + (e & f ^ ~e & g) + K[i] + W[i]) | 0, t2 = (((a >>> 2 | a << 30) ^ (a >>> 13 | a << 19) ^ (a >>> 22 | a << 10)) + (a & b ^ a & c ^ b & c)) | 0;
      q = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0; h[4] = h[4] + e | 0; h[5] = h[5] + f | 0; h[6] = h[6] + g | 0; h[7] = h[7] + q | 0;
  }
  function utf8(s) { var u = unescape(encodeURIComponent(String(s))), a = new Uint8Array(u.length); for (var i = 0; i < u.length; i++) a[i] = u.charCodeAt(i); return a; }
  function digest(bytes, h, before) { // h: starting state, before: bytes already absorbed
    h = Int32Array.from(h || H0); before = before || 0;
    var len = bytes.length, total = ((len + 8 >> 6) + 1) << 6, p = new Uint8Array(total), w = new Int32Array(16), i, bits = (before + len) * 8;
    p.set(bytes); p[len] = 128; for (i = 0; i < 4; i++) { p[total - 1 - i] = bits >>> (8 * i); p[total - 5 - i] = Math.floor(bits / 4294967296) >>> (8 * i); }
    for (var o = 0; o < total; o += 64) { for (i = 0; i < 16; i++) { var j = o + i * 4; w[i] = p[j] << 24 | p[j + 1] << 16 | p[j + 2] << 8 | p[j + 3]; } compress(h, w); }
    return h;
  }
  function hex(h) { return Array.prototype.map.call(h, function (x) { return (x >>> 0).toString(16).padStart(8, '0'); }).join(''); }
  function sha256(s) { return hex(digest(utf8(s == null ? '' : s))); }
  function pbkdf2(password, salt, rounds) {
    var key = utf8(password), i, r, b; if (key.length > 64) { var d = digest(key); key = new Uint8Array(32); for (i = 0; i < 32; i++) key[i] = d[i >> 2] >>> (24 - 8 * (i & 3)); }
    var pad = function (v) { var w = new Int32Array(16), h = Int32Array.from(H0); for (var i = 0; i < 64; i++) w[i >> 2] |= ((key[i] || 0) ^ v) << (24 - 8 * (i & 3)); compress(h, w); return h; };
    var inner = pad(0x36), outer = pad(0x5c), w = new Int32Array(16), first = utf8(salt), msg = new Uint8Array(first.length + 4);
    msg.set(first); msg[first.length + 3] = 1;
    var finish = function (h) { for (var i = 0; i < 8; i++) w[i] = h[i]; w[8] = 0x80000000 | 0; for (i = 9; i < 15; i++) w[i] = 0; w[15] = 768; };
    b = digest(msg, inner, 64); finish(b); b = Int32Array.from(outer); compress(b, w);
    var out = Int32Array.from(b), u = b;
    for (r = 1; r < rounds; r++) { finish(u); var h = Int32Array.from(inner); compress(h, w); finish(h); u = Int32Array.from(outer); compress(u, w); for (i = 0; i < 8; i++) out[i] ^= u[i]; }
    return hex(out);
  }
  var ROUNDS = 100000;
  function hashPassword(pw, salt) { return 'pbkdf2-sha256$' + ROUNDS + '$' + salt + '$' + pbkdf2(pw, salt, ROUNDS); }
  function checkPassword(pw, stored) { var p = String(stored || '').split('$'); return p.length === 4 && p[0] === 'pbkdf2-sha256' && +p[1] > 0 && pbkdf2(pw, p[2], +p[1]) === p[3]; }

  /* ---------- cells ---------- */
  var MAX = 49000; // Google allows 50,000 characters in a cell
  function parse(v, type) {
    if (v === undefined || v === null || v === '') return null;
    if (type === 'n') { var n = Number(v); return isFinite(n) ? n : null; }
    if (type === 'b') return v === true || String(v).toLowerCase() === 'true' || v === 1;
    if (type === 'j') { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch (e) { return null; } }
    if (type === 't') { if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString(); var t = Date.parse(v); return isFinite(t) ? new Date(t).toISOString() : null; }
    return String(v);
  }
  function cell(v, type) {
    if (v === undefined || v === null) return {};
    if (type === 'n') return { userEnteredValue: { numberValue: Number(v) } };
    if (type === 'b') return { userEnteredValue: { boolValue: !!v } };
    var s = type === 'j' ? JSON.stringify(v) : String(v);
    if (s.length > MAX) {
      if (type !== 'j') s = s.slice(0, MAX);
      else if (v && v.components) return cell(Object.assign({}, v, { components: [] }), type);
      else throw new Error('too large for one cell');
    }
    return { userEnteredValue: { stringValue: s } }; // always literal text, so it can never become a formula
  }

  /* ---------- an in-memory copy that remembers its changes ---------- */
  var LANES = 200, BULK = 40;
  function open(values, env) { // values: { table: rows including the header row }
    var data = {}, undo = [], n = 0, _ = Symbol('row'); // n8n switches off Object.defineProperty
    Object.keys(values).forEach(function (t) {
      if (!TABLES[t]) throw new Error('Unknown tab ' + t);
      var head = (values[t] || [])[0] || [];
      TABLES[t].forEach(function (c, i) { if (head[i] !== c.name) throw new Error('Tab "' + t + '" has changed: column ' + (i + 1) + ' should be "' + c.name + '". Run 00_setup_database, or restore the header row.'); });
      data[t] = values[t].slice(1).map(function (r, i) { if (!r || !r.some(function (x) { return x !== '' && x !== null && x !== undefined; })) return null; var o = {}; TABLES[t].forEach(function (c, k) { o[c.name] = parse(r[k], c.type); }); o[_] = { row: i + 1, dirty: {} }; return o; }).filter(Boolean);
    });
    var db = {
      now: env.now, iso: new Date(env.now).toISOString(),
      at: function (ms) { return new Date(env.now + ms).toISOString(); },
      all: function (t) { if (!data[t]) throw new Error('Tab not loaded: ' + t); return data[t]; },
      find: function (t, f) { return db.all(t).find(f) || null; },
      id: function () { return env.now * 1000 + env.base % 900 + n++; },
      ins: function (t, o) { var r = {}; TABLES[t].forEach(function (c) { r[c.name] = o[c.name] === undefined ? null : o[c.name]; }); r[_] = { isNew: true }; var a = db.all(t); a.push(r); undo.push(function () { a.splice(a.indexOf(r), 1); }); return r; },
      upd: function (t, r, p) { Object.keys(p).forEach(function (k) { var old = r[k], was = r[_].dirty && r[_].dirty[k]; r[k] = p[k]; if (r[_].dirty) r[_].dirty[k] = true; undo.push(function () { r[k] = old; if (r[_].dirty && !was) delete r[_].dirty[k]; }); }); return r; },
      del: function (t, r) { r[_].gone = true; undo.push(function () { r[_].gone = false; }); },
      mark: function () { return undo.length; }, rollback: function (m) { while (undo.length > m) undo.pop()(); },
      requests: function () {
        var out = [];
        Object.keys(data).forEach(function (t) {
          var cols = TABLES[t], sid = SHEET_ID[t];
          data[t].forEach(function (r) {
            if (r[_].isNew) return;
            if (r[_].gone) { out.push({ updateCells: { rows: [{ values: cols.map(function () { return {}; }) }], fields: 'userEnteredValue', start: { sheetId: sid, rowIndex: r[_].row, columnIndex: 0 } } }); return; }
            for (var i = 0; i < cols.length; i++) { if (!r[_].dirty[cols[i].name]) continue; var from = i, vals = []; while (i < cols.length && r[_].dirty[cols[i].name]) { vals.push(cell(r[cols[i].name], cols[i].type)); i++; } out.push({ updateCells: { rows: [{ values: vals }], fields: 'userEnteredValue', start: { sheetId: sid, rowIndex: r[_].row, columnIndex: from } } }); }
          });
          var fresh = data[t].filter(function (r) { return r[_].isNew && !r[_].gone; });
          if (fresh.length && fresh.length <= BULK) {
            var used = {}, size = env.grid[t] || 1, row = env.lane || LANES, last = 0, put = []; data[t].forEach(function (r) { if (!r[_].isNew) used[r[_].row] = 1; });
            fresh.forEach(function (r) { while (used[row]) row += LANES; last = row; put.push({ updateCells: { rows: [{ values: cols.map(function (c) { return cell(r[c.name], c.type); }) }], fields: 'userEnteredValue', start: { sheetId: sid, rowIndex: row, columnIndex: 0 } } }); row += LANES; });
            if (last >= size) out.push({ appendDimension: { sheetId: sid, dimension: 'ROWS', length: last + 1 - size + LANES } });
            out = out.concat(put);
          } else if (fresh.length) /* only the first setup adds this many */ out.push({ appendCells: { sheetId: sid, rows: fresh.map(function (r) { return { values: cols.map(function (c) { return cell(r[c.name], c.type); }) }; }), fields: 'userEnteredValue' } });
        });
        return out;
      },
      random: function (len) { if (env.used + len > env.random.length) throw new Error('not enough random data'); var s = env.random.slice(env.used, env.used + len); env.used += len; return s; }
    };
    return db;
  }

  /* ---------- helpers shared by the rules ---------- */
  var str = function (v, n) { v = v === null || v === undefined ? '' : String(v); return n ? v.slice(0, n) : v; };
  var bad = function (e) { return { ok: false, error: e }; };
  var DAY = 864e5, HOUR = 36e5, MIN = 6e4, KW = 3 * HOUR; // Kuwait has no daylight saving
  var kday = function (ms) { return new Date(ms + KW).toISOString().slice(0, 10); };
  var kstart = function (d) { var t = Date.parse(d + 'T00:00:00+03:00'); if (!isFinite(t)) throw new Error('bad date'); return t; };
  var ms = function (t) { return t ? Date.parse(t) : NaN; };
  var byId = function (a, b) { return a.id - b.id; };
  function week(now) { var d = new Date(now), k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k + 3); var y = d.getUTCFullYear(), f = new Date(Date.UTC(y, 0, 4)), w = 1 + Math.round(((d - f) / DAY - 3 + (f.getUTCDay() + 6) % 7) / 7); return y + '-' + String(w).padStart(2, '0'); }
  function setting(db, k) { var r = db.find('settings', function (x) { return x.key === k; }); return r ? r.value : null; }
  function mode(db) { return setting(db, 'app_mode') || 'DEMO'; }
  function log(db, actor, role, action, target, ok, detail) { db.ins('audit_events', { id: db.id(), at: db.iso, actor: actor || 'unknown', role: role || null, action: action, target: target || null, ok: ok, detail: detail || {} }); }
  function staff(db, tok) { if (!tok) return null; var h = sha256(tok), s = db.find('staff_sessions', function (x) { return x.token_hash === h && x.revoked !== true && ms(x.expires_at) > db.now; }); return s ? db.find('users', function (u) { return u.id === s.user_id && u.active === true; }) : null; }
  function route(db, kind, product) { var a = db.all('routing_rules').filter(function (r) { return r.kind === kind; }); return a.find(function (r) { return product && r.product_id === product; }) || a.find(function (r) { return r.product_id === '*'; }) || null; }
  var active = function (k) { return k.status === 'active'; };

  var ROLES = ['employee', 'analyst', 'editor', 'administrator', 'auditor'], A = 'administrator', AN = 'analyst', ED = 'editor', AU = 'auditor';
  // One place decides who may do what.
  var ALLOWED = { me: ROLES, logout: ROLES, dashboard: [AN, ED, A, AU], conversations: [AN, A, AU], transcript: [AN, A, AU], label_fix: [AN, A], qa_save: [AN, A], export_log: [AN, A, AU], learning: [AN, A], learning_refer: [AN, A], knowledge: [AN, ED, A, AU], kb_save: [ED, A], kb_decide: [A], kb_rollback: [A], review_close: [ED, A], sync_now: [ED, A], tasks: [AN, A, AU], task_update: [AN, A], routing_save: [A], audit: [A, AU], users: [A], user_save: [A], settings: [A], settings_save: [A] };
  function allowed(role, act) { return Object.prototype.hasOwnProperty.call(ALLOWED, act) && ALLOWED[act].indexOf(role) >= 0; }

  function findConv(db, p) {
    if (!p.sessionToken) return null; var h = sha256(p.sessionToken), c = db.find('conversations', function (x) { return x.token_hash === h && ms(x.expires_at) > db.now; }); if (!c) return null;
    if (c.audience === 'employee') { var u = staff(db, p.staffToken); if (!u || u.id !== c.user_id) return null; } return c;
  }
  // Access is decided here, before any content leaves the store.
  function loadKb(db, p) {
    var a = db.all('kb_items').filter(function (k) { return active(k) && (p.mode === 'DEMO' || k.is_demo !== true) && (k.audience === 'public' || p.audience === 'employee'); }).sort(function (x, y) { return ms(x.created_at) - ms(y.created_at); });
    var of = function (kind) { return a.filter(function (k) { return k.kind === kind; }).map(function (k) { return k.body; }); };
    return { products: of('products'), fees: of('fees'), rules: of('rules'), docs: p.need === 'docs' || p.need === 'all' ? of('docs') : [], sources: db.all('sources').map(function (s) { return { id: s.id, title: s.title, url: s.url, date: s.published }; }), settings: { fraud_contact: setting(db, 'fraud_contact') } };
  }
  function refreshFlags(db, cid) {
    var c = db.find('conversations', function (x) { return x.id === cid; }); if (!c) return;
    var L = db.all('messages').filter(function (m) { return m.conversation_id === cid && m.role === 'user' && m.labels; }).map(function (m) { return m.labels; }), any = function (k) { return L.some(function (l) { return l[k] === true; }); }, s = function (v) { return L.some(function (l) { return l.sentiment === v; }); };
    db.upd('conversations', c, { dissatisfaction: any('dissatisfaction'), complaint: any('complaint'), abuse: any('abuse'), sentiment: s('negative') ? 'negative' : s('positive') ? 'positive' : 'neutral' });
  }
  function convRows(db, f) {
    f = f || {}; var md = f.mode || mode(db), from = f.from ? kstart(f.from) : kstart(kday(db.now)) - 30 * DAY, to = (f.to ? kstart(f.to) : kstart(kday(db.now))) + DAY, count = {}, ev = {};
    db.all('messages').forEach(function (m) { count[m.conversation_id] = (count[m.conversation_id] || 0) + 1; });
    db.all('events').slice().sort(byId).forEach(function (e) { (ev[e.conversation_id] = ev[e.conversation_id] || []).push({ type: e.type, product_id: e.product_id, data: e.data || {} }); });
    return db.all('conversations').filter(function (c) { var t = ms(c.created_at); return c.mode === md && t >= from && t < to && count[c.id]; }).sort(function (a, b) { return ms(a.created_at) - ms(b.created_at); })
      .map(function (c) { return { id: c.id, audience: c.audience, lang: c.lang, topics: c.topics || [], created_at: c.created_at, team: c.team, staff_id: c.staff_ref, sentiment: c.sentiment, dissatisfaction: !!c.dissatisfaction, complaint: !!c.complaint, abuse: !!c.abuse, messages: count[c.id], events: ev[c.id] || [] }; });
  }
  function createTask(db, p) {
    var t = db.find('tasks', function (x) { return x.idem_key === p.idemKey; }); if (t) return { ok: true, ref: t.ref, duplicate: true };
    if (['lead', 'complaint', 'recovery', 'urgent', 'escalation', 'learning'].indexOf(p.kind) < 0 || !p.idemKey) throw new Error('unknown case kind');
    if (p.kind === 'lead' && (p.consent !== true || !str(p.phone))) return bad('consent_required');
    var r = route(db, p.kind, p.product_id), c = db.find('conversations', function (x) { return x.id === p.conversationId; }), letter = { lead: 'L', complaint: 'C', recovery: 'S', urgent: 'U', learning: 'T' }[p.kind] || 'E', ref;
    // Two cases can be created at the same moment, so the number is random, not the next in line.
    do { ref = 'RSD-' + letter + '-' + String(parseInt(db.random(8), 16) % 1000000).padStart(6, '0'); } while (db.find('tasks', function (x) { return x.ref === ref; }));
    var q = r ? r.queue : 'Fallback queue';
    db.ins('tasks', { id: db.id(), ref: ref, kind: p.kind, queue: q, conversation_id: p.conversationId || null, product_id: p.product_id || null, summary: str(p.summary, 800), detail: p.detail || {}, status: p.kind === 'learning' ? 'review' : 'queued', idem_key: p.idemKey, attempts: 0, next_attempt: db.iso, due_at: db.at((r && r.sla_hours || 24) * HOUR), breached: false, is_demo: c ? c.mode === 'DEMO' : true, created_at: db.iso, updated_at: db.iso });
    if (p.kind === 'lead') db.ins('consent_records', { id: db.id(), task_ref: ref, conversation_id: p.conversationId || null, scope: 'Contact by Sales about ' + (p.product_id || 'a product'), granted_at: db.iso });
    log(db, p.actor || 'rashid-workflow', 'service', 'task_create', ref, true, { kind: p.kind, queue: q });
    return { ok: true, ref: ref, duplicate: false, queue: q };
  }
  function kbPut(db, kind, body, who, demo, status) {
    var same = db.all('kb_items').filter(function (k) { return k.kind === kind && k.id === body.id; }), v = same.reduce(function (m, k) { return Math.max(m, k.version || 0); }, 0) + 1;
    if (status === 'active') same.filter(active).forEach(function (k) { db.upd('kb_items', k, { status: 'archived' }); });
    db.ins('kb_items', { kind: kind, id: body.id, version: v, body: body, is_demo: demo, audience: kind === 'docs' ? (body.audience || 'employee') : 'public', status: status, created_by: who, created_at: db.iso, approved_by: status === 'active' ? who : null, approved_at: status === 'active' ? db.iso : null }); return v;
  }
  function calcRow(db, cid, rule, input, result, selected) { var i = Object.assign({}, input), r = Object.assign({}, result); delete i.salary; delete i.obligations; delete r.salary_share; delete r.left_after; db.ins('calculations', { id: db.id(), conversation_id: cid, rule_id: str(rule.id), rule_version: str(rule.version), input: i, result: r, selected: selected, created_at: db.iso }); }
  function flow(kind, a, b) {
    var on = function (x, y) { return x.indexOf(a) >= 0 && y.indexOf(b) >= 0; };
    if (kind === 'lead') return on(['queued', 'delivered', 'delivery_failed'], ['assigned', 'cancelled']) || on(['assigned'], ['contacted', 'closed_lost']) || on(['contacted'], ['qualified', 'closed_lost']) || on(['qualified'], ['closed_won_verified', 'closed_lost']);
    if (kind === 'learning') return on(['review'], ['approved', 'cancelled']) || on(['approved'], ['assigned']) || on(['assigned'], ['completed']);
    return on(['queued', 'delivered', 'delivery_failed', 'reopened'], ['assigned', 'cancelled']) || on(['assigned'], ['investigating']) || on(['assigned', 'investigating'], ['resolved']) || on(['resolved'], ['reopened']);
  }
  var OPEN = ['queued', 'assigned', 'investigating', 'reopened'];

  /* ---------- admin actions ---------- */
  var ADMIN = {
    me: function (db, u) { return { name: u.display_name, role: u.role, mode: mode(db) }; },
    logout: function (db, u, x, p) { var h = sha256(p.token); db.all('staff_sessions').forEach(function (s) { if (s.token_hash === h) db.upd('staff_sessions', s, { revoked: true }); }); log(db, u.username, u.role, 'logout', null, true); return {}; },
    dashboard: function (db, u, x) { var w = db.all('sources').filter(function (s) { return s.kind === 'watch'; }), max = function (k) { return w.map(function (s) { return s[k]; }).filter(Boolean).sort().pop() || null; }; return { compute: 'metrics', rows: convRows(db, x), filters: x, mode: mode(db), refreshed: db.iso, freshness: { checked: max('last_checked'), success: max('last_success'), failing: w.filter(function (s) { return s.last_error; }).length } }; },
    learning: function (db, u, x) { return { compute: 'learning', rows: convRows(db, x), min_group: parseInt(setting(db, 'min_group') || 5, 10) }; },
    learning_refer: function (db, u, x) {
      if (!str(x.team) || str(x.reason).length < 5) return bad('invalid');
      return createTask(db, { kind: 'learning', summary: 'Provisional team learning need: ' + str(x.team, 80) + ' / ' + str(x.topic, 40), detail: { team: x.team, topic: x.topic || null, reason: str(x.reason, 400), provisional: true }, idemKey: 'learn|' + x.team + '|' + str(x.topic) + '|' + week(db.now), actor: u.username });
    },
    conversations: function (db, u, x) {
      var md = mode(db), has = {}, off = Math.max(0, parseInt(x.offset, 10) || 0); db.all('messages').forEach(function (m) { has[m.conversation_id] = 1; });
      return { items: db.all('conversations').filter(function (c) { return c.mode === md && has[c.id] && (!x.audience || c.audience === x.audience) && (!x.lang || c.lang === x.lang) && (!x.topic || (c.topics || []).indexOf(x.topic) >= 0) && (!x.flag || (['complaint', 'dissatisfaction', 'abuse'].indexOf(x.flag) >= 0 && c[x.flag] === true)); })
        .sort(function (a, b) { return ms(b.created_at) - ms(a.created_at); }).slice(off, off + 50).map(function (c) { return { id: c.id, audience: c.audience, lang: c.lang, topics: c.topics || [], sentiment: c.sentiment, dissatisfaction: !!c.dissatisfaction, complaint: !!c.complaint, abuse: !!c.abuse, created_at: c.created_at, is_seed: !!c.is_seed }; }) };
    },
    transcript: function (db, u, x) {
      log(db, u.username, u.role, 'transcript', x.id, true);
      return { messages: db.all('messages').filter(function (m) { return m.conversation_id === x.id; }).sort(byId).map(function (m) { return { row: m.id, role: m.role, text: m.body, labels: m.labels, at: m.created_at }; }), qa: db.all('qa_reviews').filter(function (q) { return q.conversation_id === x.id; }).sort(byId).map(function (q) { return { rubric: q.rubric, reason: q.reason, reviewer: q.reviewer, at: q.created_at }; }) };
    },
    label_fix: function (db, u, x) {
      var m = db.find('messages', function (r) { return r.id === Number(x.row) && r.role === 'user'; }); if (!m || str(x.reason).length < 3 || !x.labels || typeof x.labels !== 'object') return bad('invalid');
      var before = m.labels, why = str(x.reason, 400); db.ins('label_reviews', { id: db.id(), message_row: m.id, before: before, after: x.labels, reason: why, reviewer: u.username, created_at: db.iso });
      db.upd('messages', m, { labels: Object.assign({}, before, x.labels, { reviewed: true }), analysed_at: m.analysed_at || db.iso }); refreshFlags(db, m.conversation_id);
      log(db, u.username, u.role, 'label_fix', m.conversation_id, true, { before: before, after: x.labels, reason: why }); return {};
    },
    qa_save: function (db, u, x) {
      if (str(x.reason).length < 3 || !db.find('conversations', function (c) { return c.id === x.id; })) return bad('invalid');
      db.ins('qa_reviews', { id: db.id(), conversation_id: x.id, rubric: x.rubric || {}, reason: str(x.reason, 400), reviewer: u.username, created_at: db.iso }); log(db, u.username, u.role, 'qa_save', x.id, true, { rubric: x.rubric || null }); return {};
    },
    export_log: function (db, u, x) { log(db, u.username, u.role, 'export', str(x.what, 80), true); return {}; },
    knowledge: function (db, u) {
      return { items: db.all('kb_items').filter(function (k) { return u.role !== AN || k.audience === 'public' || active(k); }).sort(function (a, b) { return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : b.version - a.version; }).map(function (k) { return { kind: k.kind, id: k.id, version: k.version, status: k.status, is_demo: !!k.is_demo, audience: k.audience, body: k.body, by: k.created_by, at: k.created_at }; }),
        sources: db.all('sources').slice().sort(function (a, b) { return a.kind > b.kind ? -1 : a.kind < b.kind ? 1 : a.id < b.id ? -1 : 1; }).map(function (s) { var o = Object.assign({}, s); delete o.content_hash; return o; }),
        reviews: db.all('review_queue').filter(function (q) { return q.status === 'open'; }).sort(function (a, b) { return b.id - a.id; }).slice(0, 50) };
    },
    kb_save: function (db, u, x) {
      var b = x.body; if (['products', 'fees', 'rules', 'docs'].indexOf(x.kind) < 0 || !b || typeof b !== 'object' || !/^[a-z0-9_]{2,60}$/.test(str(b.id))) return bad('invalid');
      if (x.kind === 'docs' && b.audience && ['public', 'employee'].indexOf(b.audience) < 0) return bad('invalid');
      if (x.kind === 'fees' && (['fixed', 'percentage', 'tiered', 'minmax', 'free', 'actual', 'agreed', 'unknown'].indexOf(b.type) < 0 || (b.type === 'fixed' && b.amount == null) || (['percentage', 'minmax'].indexOf(b.type) >= 0 && b.percentage == null) || !b.source || !db.find('sources', function (s) { return s.id === b.source; }))) return bad('invalid');
      var demo = b.demo === undefined || b.demo === null ? true : b.demo === true || b.demo === 'true', v = kbPut(db, x.kind, Object.assign({}, b, { demo: demo }), u.username, demo, 'pending'); cell(b, 'j');
      log(db, u.username, u.role, 'kb_save', x.kind + '/' + b.id + ' v' + v, true); return { version: v };
    },
    kb_decide: function (db, u, x) {
      var same = db.all('kb_items').filter(function (k) { return k.kind === x.kind && k.id === x.id; }), k = same.find(function (i) { return i.version === Number(x.version) && i.status === 'pending'; }); if (!k) return bad('not_found');
      if (x.decision === 'approve') { same.filter(active).forEach(function (i) { db.upd('kb_items', i, { status: 'archived' }); }); db.upd('kb_items', k, { status: 'active', approved_by: u.username, approved_at: db.iso }); } else db.upd('kb_items', k, { status: 'rejected' });
      log(db, u.username, u.role, 'kb_decide', k.kind + '/' + k.id + ' v' + k.version, true, { decision: x.decision || null, same_person: k.created_by === u.username }); return {};
    },
    kb_rollback: function (db, u, x) {
      var same = db.all('kb_items').filter(function (k) { return k.kind === x.kind && k.id === x.id; }), k = same.find(function (i) { return i.version === Number(x.version) && i.status === 'archived'; }); if (!k) return bad('not_found');
      same.filter(active).forEach(function (i) { db.upd('kb_items', i, { status: 'archived' }); }); db.upd('kb_items', k, { status: 'active' }); log(db, u.username, u.role, 'kb_rollback', k.kind + '/' + k.id + ' v' + k.version, true); return {};
    },
    review_close: function (db, u, x) { var q = db.find('review_queue', function (r) { return r.id === Number(x.id); }); if (q) db.upd('review_queue', q, { status: 'resolved', resolved_by: u.username, resolved_at: db.iso }); log(db, u.username, u.role, 'review_close', str(x.id), true); return {}; },
    sync_now: function (db, u) { log(db, u.username, u.role, 'sync_now', null, true); return { run: 'sync' }; },
    tasks: function (db, u, x) {
      var demo = mode(db) === 'DEMO'; log(db, u.username, u.role, 'tasks', x.kind, true);
      return { items: db.all('tasks').filter(function (t) { return !!t.is_demo === demo && (!x.kind || t.kind === x.kind); }).sort(function (a, b) { return b.id - a.id; }).slice(0, 200).map(function (t) { return { ref: t.ref, kind: t.kind, queue: t.queue, product_id: t.product_id, summary: t.summary, detail: t.detail || {}, status: t.status, owner: t.owner, receipt_id: t.receipt_id, attempts: t.attempts || 0, due_at: t.due_at, breached: !!t.breached || (ms(t.due_at) < db.now && OPEN.indexOf(t.status) >= 0), created_at: t.created_at }; }),
        routing: db.all('routing_rules').slice().sort(function (a, b) { return a.kind + '|' + a.product_id < b.kind + '|' + b.product_id ? -1 : 1; }), external: db.all('routing_rules').some(function (r) { return r.endpoint_url; }) };
    },
    task_update: function (db, u, x) {
      var t = db.find('tasks', function (r) { return r.ref === x.ref; }), from; if (!t) return bad('not_found'); if (!flow(t.kind, t.status, x.status)) return bad('invalid_transition');
      if (x.status === 'closed_won_verified' && str(x.evidence).length < 3) return bad('evidence_required');
      from = t.status; db.upd('tasks', t, { status: x.status, owner: str(x.owner, 80) || t.owner, detail: 'evidence' in x ? Object.assign({}, t.detail, { evidence: str(x.evidence, 200) }) : t.detail, updated_at: db.iso });
      log(db, u.username, u.role, 'task_update', t.ref, true, { from: from, to: x.status }); return {};
    },
    routing_save: function (db, u, x) {
      var url = str(x.endpoint_url), hours = parseInt(x.sla_hours, 10), pid = str(x.product_id) || '*'; if ((url && !/^https:\/\/[a-zA-Z0-9.-]+\.[a-z]{2,}(\/|$)/.test(url)) || !str(x.kind) || !str(x.queue) || !isFinite(hours)) return bad('invalid');
      var v = { queue: str(x.queue, 80), endpoint_url: url || null, sla_hours: Math.max(1, Math.min(720, hours)) }, r = db.find('routing_rules', function (q) { return q.kind === x.kind && q.product_id === pid; });
      if (r) db.upd('routing_rules', r, v); else db.ins('routing_rules', Object.assign({ kind: x.kind, product_id: pid }, v)); log(db, u.username, u.role, 'routing_save', x.kind + '/' + pid, true, x); return {};
    },
    audit: function (db, u, x) {
      var from = x.from ? kstart(x.from) : -Infinity, off = Math.max(0, parseInt(x.offset, 10) || 0), tg = str(x.target).toLowerCase();
      return { items: db.all('audit_events').filter(function (e) { return (!x.actor || e.actor === x.actor) && (!x.act || e.action === x.act) && (!tg || str(e.target).toLowerCase().indexOf(tg) >= 0) && ms(e.at) >= from; }).sort(function (a, b) { return b.id - a.id; }).slice(off, off + 100) };
    },
    users: function (db) { return { items: db.all('users').slice().sort(function (a, b) { return a.username < b.username ? -1 : 1; }).map(function (r) { return { username: r.username, name: r.display_name, role: r.role, team: r.team, active: r.active === true }; }) }; },
    user_save: function (db, u, x) {
      var name = str(x.username), pw = str(x.password), on = x.active === undefined || x.active === null ? true : x.active === true || x.active === 'true'; if (!/^[a-z0-9._-]{3,40}$/.test(name) || (pw && pw.length < 12) || ROLES.indexOf(x.role) < 0) return bad('invalid');
      if (name === u.username && (x.role !== A || !on)) return bad('own_account');
      var r = db.find('users', function (q) { return q.username === name; });
      if (r) {
        var ch = { display_name: str(x.name) || r.display_name, role: x.role, team: str(x.team) || null, active: on }; if (pw) ch.password_hash = hashPassword(pw, db.random(32)); db.upd('users', r, ch);
        if (r.id !== u.id) db.all('staff_sessions').forEach(function (s) { if (s.user_id === r.id && !s.revoked) db.upd('staff_sessions', s, { revoked: true }); });
      } else { if (!pw) return bad('invalid'); db.ins('users', { id: db.id(), username: name, display_name: str(x.name) || name, password_hash: hashPassword(pw, db.random(32)), role: x.role, team: str(x.team) || null, active: true, failed: 0, is_demo: false, created_at: db.iso }); }
      log(db, u.username, u.role, 'user_save', name, true, { role: x.role, active: on, password_changed: !!pw }); return {};
    },
    settings: function (db) { var o = {}; db.all('settings').forEach(function (s) { o[s.key] = s.value === null ? '' : s.value; }); return { items: o }; },
    settings_save: function (db, u, x) {
      var k = x.key, v = str(x.value, 300);
      if (['app_mode', 'ai_provider', 'ai_model', 'ai_internal_ok', 'fraud_contact', 'min_group', 'retention_days'].indexOf(k) < 0 || (k === 'app_mode' && ['DEMO', 'LIVE'].indexOf(v) < 0) || (k === 'ai_provider' && ['none', 'openai', 'anthropic'].indexOf(v) < 0) || (k === 'min_group' && !/^([5-9]|[1-9][0-9])$/.test(v)) || (k === 'retention_days' && !/^[1-9][0-9]{0,3}$/.test(v))) return bad('invalid');
      var r = db.find('settings', function (s) { return s.key === k; }); log(db, u.username, u.role, 'settings_save', k, true, { before: r ? r.value : null, after: v });
      if (r) db.upd('settings', r, { value: v, updated_at: db.iso }); else db.ins('settings', { key: k, value: v, updated_at: db.iso }); return {};
    }
  };
  var ADMIN_TABS = { dashboard: 'sources conversations messages events', learning: 'conversations messages events', learning_refer: 'tasks routing_rules conversations consent_records', conversations: 'conversations messages', transcript: 'messages qa_reviews', label_fix: 'messages label_reviews conversations', qa_save: 'conversations qa_reviews', knowledge: 'kb_items sources review_queue', kb_save: 'kb_items sources', kb_decide: 'kb_items', kb_rollback: 'kb_items', review_close: 'review_queue', tasks: 'tasks routing_rules', task_update: 'tasks', routing_save: 'routing_rules' };

  /* ---------- everything the workflows can ask for: [tabs to read, rule] ---------- */
  var FN = {
    login: ['users staff_sessions audit_events', function (db, p) {
      var name = str(p.username).trim().toLowerCase(), u = db.find('users', function (x) { return x.username === name; });
      if (!u) { pbkdf2('x', 'unknown-user', ROUNDS); log(db, str(p.username, 60), null, 'login', null, false, { reason: 'unknown user' }); return bad('login_failed'); }
      if (u.active !== true || ms(u.locked_until) > db.now) { log(db, u.username, u.role, 'login', null, false, { reason: 'inactive or locked' }); return bad('login_failed'); }
      if (!checkPassword(str(p.password), u.password_hash)) { var n = (u.failed || 0) + 1; db.upd('users', u, n >= 5 ? { failed: 0, locked_until: db.at(15 * MIN) } : { failed: n }); log(db, u.username, u.role, 'login', null, false, { reason: 'wrong password' }); return bad('login_failed'); }
      if (u.failed || u.locked_until) db.upd('users', u, { failed: 0, locked_until: null });
      var tok = db.random(64); db.ins('staff_sessions', { token_hash: sha256(tok), user_id: u.id, created_at: db.iso, expires_at: db.at(8 * HOUR), revoked: false }); log(db, u.username, u.role, 'login', null, true);
      return { ok: true, token: tok, user: { name: u.display_name, role: u.role, team: u.team } };
    }],
    start_session: ['conversations settings users staff_sessions', function (db, p) {
      if (db.all('conversations').filter(function (c) { return !c.is_seed && ms(c.created_at) > db.now - MIN; }).length >= 30) return bad('rate_limited');
      var u = null, md = mode(db), lang = ['ar','en','fr','hi','bn','ur','tl','nl','ne','es'].indexOf(p.locale) >= 0 ? p.locale : 'ar'; if (p.staffToken) { u = staff(db, p.staffToken); if (!u) return bad('signed_out'); }
      var tok = db.random(64), h = db.random(32), cid = [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-'), aud = u ? 'employee' : 'customer';
      db.ins('conversations', { id: cid, token_hash: sha256(tok), audience: aud, user_id: u && u.id, staff_ref: u && u.username, team: u && u.team, mode: md, is_seed: false, lang: lang, state: {}, topics: [], sentiment: 'neutral', dissatisfaction: false, complaint: false, abuse: false, created_at: db.iso, last_at: db.iso, expires_at: db.at(12 * HOUR) });
      return { ok: true, sessionToken: tok, conversationId: cid, audience: aud, mode: md, locale: lang };
    }],
    // Also returns the permitted content, so one chat message needs only two reads and two writes.
    begin_turn: ['conversations messages settings users staff_sessions kb_items sources', function (db, p) {
      var mid = str(p.messageId, 80), text = str(p.text); if (!/^[A-Za-z0-9_-]{6,80}$/.test(mid) || text.length < 1 || text.length > 2000) return bad('invalid');
      var c = findConv(db, p); if (!c) return bad('session_expired');
      var mine = db.all('messages').filter(function (m) { return m.conversation_id === c.id; }), done = mine.find(function (m) { return m.message_id === mid && m.role === 'assistant'; }); if (done) return { ok: true, duplicate: true, response: done.response };
      if (ms(c.busy_until) > db.now) return bad('busy');
      if (mine.filter(function (m) { return m.role === 'user' && ms(m.created_at) > db.now - MIN; }).length >= 20) return bad('rate_limited');
      db.upd('conversations', c, { busy_until: db.at(45000), last_at: db.iso });
      if (!mine.some(function (m) { return m.message_id === mid && m.role === 'user'; })) db.ins('messages', { id: db.id(), conversation_id: c.id, message_id: mid, role: 'user', body: text, labels: p.labels || null, analysed_at: p.labels ? db.iso : null, created_at: db.iso });
      var kb = loadKb(db, { mode: c.mode, audience: c.audience, need: 'docs' });
      return { ok: true, duplicate: false, conversationId: c.id, audience: c.audience, mode: c.mode, state: c.state || {}, messageId: mid, ai: { provider: setting(db, 'ai_provider') || 'none', model: setting(db, 'ai_model') || '', internal_ok: setting(db, 'ai_internal_ok') === 'true' }, products: kb.products.map(function (b) { return { id: b.id, aliases: b.aliases, name: b.name, category: b.category }; }), kb: kb };
    }],
    create_task: ['tasks routing_rules conversations consent_records audit_events', createTask],
    save_turn: ['messages conversations events calculations', function (db, p) {
      var same = function (role) { return function (m) { return m.conversation_id === p.conversationId && m.message_id === p.messageId && m.role === role; }; }, old = db.find('messages', same('assistant')); if (old) return old.response;
      var cid = p.conversationId, c = db.find('conversations', function (x) { return x.id === cid; }), q = db.find('messages', same('user')), cal = p.calculation; if (!c) throw new Error('conversation not found');
      db.ins('messages', { id: db.id(), conversation_id: cid, message_id: p.messageId, role: 'assistant', body: str(p.response.reply), response: p.response, created_at: db.iso });
      (p.events || []).forEach(function (e) { db.ins('events', { id: db.id(), conversation_id: cid, message_id: p.messageId, type: e.type, product_id: e.product_id || null, data: e.data || {}, created_at: db.iso }); });
      if (cal && cal.result && cal.result.ok === true) calcRow(db, cid, cal.rule || {}, cal.input, cal.result, false);
      if (q) db.upd('messages', q, { topic: p.topic || null });
      var topics = c.topics || []; db.upd('conversations', c, { state: p.state || {}, lang: p.lang || c.lang, topics: !p.topic || topics.indexOf(p.topic) >= 0 ? topics : topics.concat(p.topic), busy_until: null, last_at: db.iso }); refreshFlags(db, cid);
      return p.response;
    }],
    unlabelled: ['messages', function (db) { return { items: db.all('messages').filter(function (m) { return m.role === 'user' && !m.analysed_at; }).sort(byId).slice(0, 200).map(function (m) { return { id: m.id, text: m.body }; }) }; }],
    apply_labels: ['messages conversations', function (db, p) {
      var n = 0; (p.items || []).forEach(function (x) { var m = db.find('messages', function (r) { return r.id === Number(x.id) && !r.analysed_at; }); if (m) { n++; db.upd('messages', m, { labels: x.labels, analysed_at: db.iso }); refreshFlags(db, m.conversation_id); } }); return { ok: true, labelled: n };
    }],
    chat_extra: ['conversations users staff_sessions messages feedback tasks events kb_items calculations', function (db, p) {
      var c = findConv(db, p); if (!c) return bad('session_expired');
      if (p.action === 'history') return { ok: true, messages: db.all('messages').filter(function (m) { return m.conversation_id === c.id; }).sort(byId).map(function (m) { return { role: m.role, text: m.body, response: m.response, at: m.created_at }; }) };
      if (p.action === 'feedback') {
        var r = Number(p.rating); if ((r !== 1 && r !== -1) || !db.find('messages', function (m) { return m.conversation_id === c.id && m.message_id === p.messageId && m.role === 'assistant'; })) return bad('invalid');
        var f = db.find('feedback', function (x) { return x.conversation_id === c.id && x.message_id === p.messageId; }); if (f) db.upd('feedback', f, { rating: r }); else db.ins('feedback', { id: db.id(), conversation_id: c.id, message_id: p.messageId, rating: r, created_at: db.iso }); return { ok: true };
      }
      if (p.action === 'task_status') return { ok: true, tasks: db.all('tasks').filter(function (t) { return t.conversation_id === c.id && t.kind !== 'recovery'; }).sort(byId).map(function (t) { return { ref: t.ref, status: t.status, kind: t.kind }; }) };
      if (p.action === 'event') { if (['recommendation_viewed', 'comparison_opened', 'scenario_selected'].indexOf(p.type) < 0) return bad('invalid'); db.ins('events', { id: db.id(), conversation_id: c.id, type: p.type, product_id: str(p.productId, 60) || null, data: {}, created_at: db.iso }); return { ok: true }; }
      if (p.action === 'calc_begin') { var k = db.find('kb_items', function (x) { return x.kind === 'rules' && active(x) && x.id === p.ruleId && (c.mode === 'DEMO' || x.is_demo !== true); }); return { ok: true, conversationId: c.id, rule: k ? k.body : null }; }
      if (p.action === 'calc_save') {
        db.upd('conversations', c, { state: Object.assign({}, c.state, { calc: p.calc }) });
        if (p.selected === true) { calcRow(db, c.id, p.rule || {}, p.calc, p.result, true); db.ins('events', { id: db.id(), conversation_id: c.id, type: 'scenario_selected', product_id: (p.rule || {}).product_id || null, data: {}, created_at: db.iso }); } return { ok: true };
      }
      return bad('invalid');
    }],
    admin: ['', function (db, p) {
      var u = staff(db, p.token), a = str(p.action), x = p.args && typeof p.args === 'object' ? p.args : {}; if (!u) return bad('signed_out');
      if (!allowed(u.role, a)) { log(db, u.username, u.role, a, null, false, { reason: 'not permitted' }); return bad('forbidden'); }
      var m = db.mark(), r;
      try { r = ADMIN[a](db, u, x, p); db.requests(); } catch (e) { db.rollback(m); log(db, u.username, u.role, a, null, false, { error: str(e.message, 200) }); return bad('invalid'); }
      return r.ok === false ? r : Object.assign({ ok: true }, r);
    }],
    watch_pages: ['sources', function (db) { return { items: db.all('sources').filter(function (s) { return s.kind === 'watch'; }).map(function (s) { return { id: s.id, url: s.url }; }) }; }],
    sync_result: ['sources source_versions review_queue', function (db, p) {
      var s = db.find('sources', function (x) { return x.id === p.id; }); if (!s) return { ok: false };
      if (p.success !== true) { db.upd('sources', s, { last_checked: db.iso, last_error: str(p.error || 'failed', 300) }); return { ok: true, result: 'failed' }; }
      var h = sha256(p.text), first = !s.content_hash; if (s.content_hash === h) { db.upd('sources', s, { last_checked: db.iso, last_success: db.iso, last_error: null }); return { ok: true, result: 'unchanged' }; }
      var v = (s.version || 1) + (first ? 0 : 1); db.ins('source_versions', { id: db.id(), source_id: s.id, version: v, content_hash: h, snapshot: str(p.text, 45000), created_at: db.iso });
      if (!first) db.ins('review_queue', { id: db.id(), kind: 'source_changed', ref: s.id, detail: { title: s.title, url: s.url }, status: 'open', created_at: db.iso });
      db.upd('sources', s, { last_checked: db.iso, last_success: db.iso, last_changed: db.iso, last_error: null, version: v, content_hash: h }); return { ok: true, result: first ? 'first_snapshot' : 'changed' };
    }],
    day_rows: ['conversations messages events settings', function (db) { return { days: [kday(db.now - DAY), kday(db.now)].map(function (d) { return { day: d, mode: mode(db), rows: convRows(db, { from: d, to: d }) }; }) }; }],
    save_report: ['report_aggregates', function (db, p) { var r = db.find('report_aggregates', function (x) { return x.day === p.day && x.mode === p.mode; }), v = { body: p.body, computed_at: db.iso }; if (r) db.upd('report_aggregates', r, v); else db.ins('report_aggregates', Object.assign({ day: p.day, mode: p.mode }, v)); return { ok: true }; }],
    learning_rows: ['conversations messages events settings', function (db) { return { rows: convRows(db, { from: kday(db.now - 28 * DAY) }), min_group: parseInt(setting(db, 'min_group') || 5, 10) }; }],
    workflow_error: ['audit_events review_queue', function (db, p) { log(db, 'rashid-workflow', 'service', 'workflow_error', p.workflow, false, p); db.ins('review_queue', { id: db.id(), kind: 'workflow_error', ref: p.workflow, detail: p, status: 'open', created_at: db.iso }); return { ok: true }; }],
    delivery_due: ['tasks routing_rules', function (db) {
      db.all('tasks').forEach(function (t) { if (!t.breached && ms(t.due_at) < db.now && OPEN.indexOf(t.status) >= 0) db.upd('tasks', t, { breached: true }); });
      return { items: db.all('tasks').filter(function (t) { return t.status === 'queued' && !(ms(t.next_attempt) > db.now) && (t.attempts || 0) < 5 && t.kind !== 'learning'; }).map(function (t) { return { t: t, r: route(db, t.kind, t.product_id) }; }).filter(function (o) { return o.r && o.r.endpoint_url; }).sort(function (a, b) { return (b.t.kind === 'urgent') - (a.t.kind === 'urgent') || a.t.id - b.t.id; }).slice(0, 20)
        .map(function (o) { var t = o.t; return { id: t.id, url: o.r.endpoint_url, payload: { idempotencyKey: t.ref, reference: t.ref, kind: t.kind, queue: t.queue, product: t.product_id, summary: t.summary, detail: t.detail || {}, createdAt: t.created_at } }; }) };
    }],
    delivery_result: ['tasks delivery_attempts review_queue audit_events', function (db, p) {
      var t = db.find('tasks', function (x) { return x.id === Number(p.id); }), rc = str(p.receipt, 120), n; if (!t || t.status !== 'queued') return { ok: true };
      n = (t.attempts || 0) + 1; db.ins('delivery_attempts', { id: db.id(), task_id: t.id, ok: !!rc, http_status: p.status || 0, detail: str(p.detail, 300), created_at: db.iso });
      if (rc) db.upd('tasks', t, { status: 'delivered', receipt_id: rc, attempts: n, updated_at: db.iso });
      else { db.upd('tasks', t, { attempts: n, next_attempt: db.at(5 * Math.pow(2, n - 1) * MIN), status: n >= 5 ? 'delivery_failed' : t.status, updated_at: db.iso }); if (n >= 5) db.ins('review_queue', { id: db.id(), kind: 'delivery_failed', ref: t.ref, detail: { title: t.queue }, status: 'open', created_at: db.iso }); }
      log(db, 'rashid-workflow', 'service', 'delivery_attempt', t.ref, !!rc, { status: p.status || 0 }); return { ok: true };
    }],
    apply_retention: ['settings conversations messages events feedback qa_reviews calculations tasks staff_sessions', function (db) {
      var d = parseInt(setting(db, 'retention_days'), 10), old = {}, n = 0;
      if (d > 0) {
        db.all('conversations').forEach(function (c) { if (!c.is_seed && ms(c.last_at) < db.now - d * DAY) { old[c.id] = 1; n++; db.del('conversations', c); } });
        ['messages', 'events', 'feedback', 'qa_reviews', 'calculations'].forEach(function (t) { db.all(t).forEach(function (r) { if (old[r.conversation_id]) db.del(t, r); }); }); db.all('tasks').forEach(function (t) { if (old[t.conversation_id]) db.upd('tasks', t, { conversation_id: null }); });
      }
      db.all('staff_sessions').forEach(function (s) { if (ms(s.expires_at) < db.now - 7 * DAY) db.del('staff_sessions', s); }); return { ok: true, deleted: n };
    }],
    // Loads the starting content and made-up history. Running it again never overwrites your edits or passwords.
    install: [NAMES.join(' '), function (db, p) {
      var pw = str(p.adminPassword), has = function (t, f) { return db.all(t).some(f); };
      if (pw.length < 11 && !has('users', function (u) { return u.role === A; })) throw new Error('Set adminPassword to at least 11 characters in the Settings node');
      var S = { app_mode: 'DEMO', ai_provider: 'none', ai_model: '', ai_internal_ok: 'false', fraud_contact: '', min_group: '5' }; Object.keys(S).forEach(function (k) { if (!has('settings', function (s) { return s.key === k; })) db.ins('settings', { key: k, value: S[k], updated_at: db.iso }); });
      var src = p.kb.sources.map(function (s) { return { id: s.id, title: s.title, url: s.url, published: s.date, kind: 'reference' }; }).concat([['kib_personal', 'KIB Personal Banking (EN)', 'Bank.html'], ['kib_accounts', 'KIB Accounts (EN)', 'Bank/accounts.html'], ['kib_cards', 'KIB Cards (EN)', 'Cards.html'], ['kib_deposit', 'KIB Term Deposit (EN)', 'Invest/Deposits/KIB-Term-Deposit.html'], ['kib_calc', 'KIB Calculators (EN)', 'Bank/ways-to-Bank/KIB-Calculators.html']].map(function (s) { return { id: s[0], title: s[1], url: 'https://www.kib.com.kw/en/home/Personal/' + s[2], kind: 'watch' }; }));
      src.forEach(function (s) { if (!has('sources', function (x) { return x.id === s.id; })) db.ins('sources', Object.assign({ version: 1 }, s)); });
      ['products', 'fees', 'rules', 'docs'].forEach(function (kind) { (p.kb[kind] || []).forEach(function (b) { var same = db.all('kb_items').filter(function (k) { return k.kind === kind && k.id === b.id; }), cur = same.find(active);
        // New content replaces only what setup itself wrote, never an item your staff saved.
        if (!same.length || (cur && cur.created_by === 'install' && !same.some(function (k) { return k.created_by !== 'install'; }) && JSON.stringify(cur.body) !== JSON.stringify(b))) kbPut(db, kind, b, 'install', b.demo === undefined ? kind === 'docs' : b.demo === true, 'active'); });
        db.all('kb_items').filter(function (k) { return k.kind === kind && active(k) && k.created_by === 'install' && !p.kb[kind].some(function (b) { return b.id === k.id; }); }).forEach(function (k) { db.upd('kb_items', k, { status: 'archived' }); }); });
      [['lead', 'Sales (demo)', 24], ['complaint', 'Complaints (demo)', 48], ['recovery', 'Service recovery (demo)', 48], ['urgent', 'Urgent security (demo)', 1], ['escalation', 'Contact Center (demo)', 24], ['learning', 'Learning and Development (demo)', 336]].forEach(function (r) { if (!has('routing_rules', function (x) { return x.kind === r[0] && x.product_id === '*'; })) db.ins('routing_rules', { kind: r[0], product_id: '*', queue: r[1], sla_hours: r[2] }); });
      if (pw.length >= 11) [['admin', 'Administrator', A, null], ['employee1', 'Demo Employee', 'employee', 'Team A (demo)'], ['analyst1', 'Demo Analyst', AN, null], ['editor1', 'Demo Knowledge Editor', ED, null], ['auditor1', 'Demo Auditor', AU, null]].forEach(function (v) { if (!has('users', function (u) { return u.username === v[0]; })) db.ins('users', { id: db.id(), username: v[0], display_name: v[1], password_hash: hashPassword(pw, db.random(32)), role: v[2], team: v[3], active: true, failed: 0, is_demo: v[0] !== 'admin', created_at: db.iso }); });
      if (!has('conversations', function (c) { return c.is_seed; })) {
        var n = 0, id = function () { return n++ + 1; }; // small numbers, so demo history always sorts before new records
        p.seed.conversations.forEach(function (c) {
          db.ins('conversations', { id: c.id, audience: c.audience, team: c.team, staff_ref: c.staff_id, mode: 'DEMO', is_seed: true, lang: c.lang, state: {}, topics: c.topics || [], sentiment: 'neutral', dissatisfaction: false, complaint: false, abuse: false, created_at: c.created_at, last_at: c.created_at });
          c.messages.forEach(function (m) { db.ins('messages', { id: id(), conversation_id: c.id, message_id: m.id, role: m.role, body: m.text, labels: m.labels || null, topic: m.topic || null, analysed_at: db.iso, created_at: m.at }); });
          c.events.forEach(function (e) { db.ins('events', { id: id(), conversation_id: c.id, type: e.type, product_id: e.product_id, data: e.data || {}, created_at: e.at }); }); refreshFlags(db, c.id);
        });
        p.seed.tasks.forEach(function (t) { if (!has('tasks', function (x) { return x.ref === t.ref; })) db.ins('tasks', { id: id(), ref: t.ref, kind: t.kind, queue: (route(db, t.kind) || {}).queue || 'Fallback queue', conversation_id: t.conversation_id, product_id: t.product_id || null, summary: t.summary, detail: {}, status: 'queued', idem_key: 'seed|' + t.ref, attempts: 0, next_attempt: t.created_at, due_at: new Date(ms(t.created_at) + 2 * DAY).toISOString(), breached: false, is_demo: true, created_at: t.created_at, updated_at: t.created_at }); });
      }
      log(db, 'install', 'service', 'install', null, true);
      var count = function (kind) { return db.all('kb_items').filter(function (k) { return k.kind === kind && active(k); }).length; };
      return { ok: true, products: count('products'), fees: count('fees'), conversations: db.all('conversations').length, users: db.all('users').map(function (u) { return u.username; }) };
    }]
  };

  /* ---------- entry points used by workflow 18 and by setup ---------- */
  function tabs(items) { // every tab a list of requests needs
    var need = {}; items.forEach(function (i) { if (!Object.prototype.hasOwnProperty.call(FN, i.fn)) throw new Error('Unknown request ' + i.fn); var list = FN[i.fn][0]; if (i.fn === 'admin') { var a = str(i.p && i.p.action); list = 'users staff_sessions audit_events settings ' + (Object.prototype.hasOwnProperty.call(ADMIN_TABS, a) ? ADMIN_TABS[a] : ''); } list.split(' ').forEach(function (t) { if (t) need[t] = 1; }); });
    return NAMES.filter(function (t) { return need[t]; });
  }
  function run(items, names, valueRanges, random, now, execution) {
    var values = {}, grid = {}, id = parseInt(execution, 10); names.forEach(function (t, i) { var v = valueRanges[i] || {}; values[t] = v.values || []; grid[t] = Math.max(values[t].length, +(/(\d+)$/.exec(v.range || '') || [0, 0])[1]); });
    if (!isFinite(id)) throw new Error('n8n gave no execution number');
    var db = open(values, { now: now, random: random, used: 0, base: parseInt(random.slice(-4), 16), grid: grid, lane: id % LANES }); // the last 4 characters only spread record ids
    var results = items.map(function (i) { return FN[i.fn][1](db, i.p || {}); });
    return { results: results, requests: db.requests() };
  }
  function setupRequests(sheets) { // creates missing tabs with a header row
    var have = {}; (sheets || []).forEach(function (s) { have[s.properties.title] = s.properties.sheetId; });
    var out = []; NAMES.forEach(function (t) {
      if (t in have) { if (have[t] !== SHEET_ID[t]) throw new Error('This Google Sheet already has a tab named "' + t + '" that Rashid did not create. Use an empty Google Sheet.'); return; }
      out.push({ addSheet: { properties: { sheetId: SHEET_ID[t], title: t, gridProperties: { rowCount: 200, columnCount: TABLES[t].length, frozenRowCount: 1 } } } });
      out.push({ updateCells: { rows: [{ values: TABLES[t].map(function (c) { return { userEnteredValue: { stringValue: c.name }, userEnteredFormat: { textFormat: { bold: true } } }; }) }], fields: 'userEnteredValue,userEnteredFormat.textFormat.bold', start: { sheetId: SHEET_ID[t], rowIndex: 0, columnIndex: 0 } } });
    }); return out;
  }
  return { tabs: tabs, run: run, setupRequests: setupRequests, TABLES: TABLES, SHEET_ID: SHEET_ID, FN: Object.keys(FN), allowed: allowed, sha256: sha256, pbkdf2: pbkdf2, week: week };
})();
if (typeof module !== 'undefined') module.exports = STORE;
