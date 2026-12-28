// Builds n8n/workflows/*.json and console.html (employees, admin, showcase) from src/. index.html is the RASHED customer chat and is edited directly. Run: node build.js
const fs = require('fs'), path = require('path'), R = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
const ENGINE = R('src/engine.js').replace(/if \(typeof module[^\n]*\n?/, ''), DATA = JSON.stringify(JSON.parse(R('src/data.json'))), STORE_SRC = R('src/store.js').replace(/if \(typeof module[^\n]*\n?/, '');
const GOOGLE = { googleApi: { id: 'RashidGoogle0000', name: 'Rashid Google Sheets' } }, SHEET = 'RASHID_SPREADSHEET_ID'; // the installer fills in both
const wid = n => 'RashidWf' + n + '000000';
const NAMES = { '00': '00_setup_database', '01': '01_conversation_entry', '02': '02_product_specialist', '03': '03_policy_procedure_specialist', '04': '04_fee_lookup_and_calculation', '05': '05_public_knowledge_sync', '06': '06_internal_document_ingestion', '07': '07_conversation_analytics', '08': '08_report_aggregation', '09': '09_error_and_escalation', '10': '10_calculator_orchestration', '11': '11_sales_lead_routing', '12': '12_complaint_and_service_recovery', '13': '13_learning_needs_referrals', '14': '14_delivery_and_sla_monitoring', '15': '15_voice_workflow_bridge', '16': '16_ai_gateway', '17': '17_staff_and_admin_api', '18': '18_sheets_store' };
let N, C, seq, before;
const start = () => { N = []; C = {}; seq = 0; before = {}; };
const node = (name, type, typeVersion, x, y, parameters, extra = {}) => { N.push({ id: 'n' + (++seq), name, type, typeVersion, position: [x * 230, y * 170], parameters, ...extra }); return name; };
const link = (a, b, out = 0) => { b = before[b] || b; // a store call is two nodes: links into it go to the first
  const m = (C[a] = C[a] || { main: [] }).main; while (m.length <= out) m.push([]); m[out].push({ node: b, type: 'main', index: 0 }); };
const chain = (...n) => n.reduce((a, b) => (link(a, b), b));
const hook = (name, p, x, y) => node(name, 'n8n-nodes-base.webhook', 2, x, y, { httpMethod: 'POST', path: p, responseMode: 'lastNode', responseData: 'firstEntryJson', options: { allowedOrigins: '*' } }, { webhookId: p.replace(/\W/g, '-') });
const sub = (name, x, y) => node(name, 'n8n-nodes-base.executeWorkflowTrigger', 1.1, x, y, { inputSource: 'passthrough' });
const code = (name, x, y, js, eng = true) => node(name, 'n8n-nodes-base.code', 2, x, y, { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: (eng ? '// ===== Rashid engine (generated from src/engine.js; do not edit here) =====\n' + ENGINE + '\n// ===== This step =====\n' : '') + js });
const call = (name, n, x, y, extra = {}, wait = true) => node(name, 'n8n-nodes-base.executeWorkflow', 1.2, x, y, { source: 'database', workflowId: { __rl: true, value: wid(n), mode: 'list', cachedResultName: NAMES[n] }, workflowInputs: { mappingMode: 'defineBelow', value: {}, matchingColumns: [], schema: [], attemptToConvertTypes: false, convertFieldsToString: true }, mode: 'once', options: { waitForSubWorkflow: wait } }, extra);
// Runs one rule from src/store.js through workflow 18. The result arrives as $json.r.
const db = (name, x, y, fn, arg, once) => { const first = name + ': request'; code(first, x - .45, y, `return $input.all()${once ? '.slice(0, 1)' : ''}.map(i => { const $json = i.json; return { json: { fn: '${fn}', p: ${arg || '{}'} } }; });`, false); call(name, '18', x, y); link(first, name); before[name] = first; return name; };
const google = (name, x, y, p) => node(name, 'n8n-nodes-base.httpRequest', 4.2, x, y, { authentication: 'predefinedCredentialType', nodeCredentialType: 'googleApi', ...p }, { credentials: GOOGLE, retryOnFail: true, maxTries: 4, waitBetweenTries: 5000 });
const API = 'https://sheets.googleapis.com/v4/spreadsheets/' + SHEET;
const iff = (name, x, y, expr) => node(name, 'n8n-nodes-base.if', 2.2, x, y, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: 'c1', leftValue: `={{ ${expr} }}`, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }], combinator: 'and' }, looseTypeValidation: true, options: {} });
const sw = (name, x, y, expr, keys) => node(name, 'n8n-nodes-base.switch', 3.2, x, y, { mode: 'rules', rules: { values: keys.map((k, i) => ({ conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 }, conditions: [{ id: 's' + i, leftValue: `={{ ${expr} }}`, rightValue: k, operator: { type: 'string', operation: 'equals' } }], combinator: 'and' }, renameOutput: true, outputKey: k })) }, looseTypeValidation: true, options: { fallbackOutput: 'extra' } });
const every = (name, x, y, rule) => node(name, 'n8n-nodes-base.scheduleTrigger', 1.2, x, y, { rule: { interval: [rule] } });
const note = (x, y, w, h, content) => N.push({ id: 'n' + (++seq), name: 'Note ' + seq, type: 'n8n-nodes-base.stickyNote', typeVersion: 1, position: [x * 230, y * 170], parameters: { content, width: w, height: h } });
const OUT = path.join(__dirname, 'n8n/workflows'), manifest = [];
const save = (n, privacy, info) => {
  const settings = { executionOrder: 'v1', timezone: 'Asia/Kuwait', saveDataSuccessExecution: 'none', saveDataErrorExecution: privacy ? 'none' : 'all', saveManualExecutions: false, saveExecutionProgress: false, executionTimeout: 120 };
  if (n !== '09' && n !== '00' && n !== '18') settings.errorWorkflow = wid('09');
  const w = { id: wid(n), name: 'Rashid ' + NAMES[n], active: false, nodes: N, connections: C, settings, pinData: {}, tags: [] };
  fs.writeFileSync(path.join(OUT, NAMES[n] + '.json'), JSON.stringify(w, null, 2));
  const calls = N.filter(x => x.type.endsWith('.executeWorkflow')).map(x => x.parameters.workflowId.cachedResultName);
  manifest.push({ file: NAMES[n] + '.json', id: w.id, calls: [...new Set(calls)], webhooks: N.filter(x => x.type.endsWith('.webhook')).map(x => 'POST /webhook/' + x.parameters.path), schedules: N.filter(x => x.type.endsWith('.scheduleTrigger')).map(x => x.name), credentials: [...new Set(N.flatMap(x => Object.values(x.credentials || {}).map(c => c.name)))], ...info });
};
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });

/* 00 */
start();
note(-.2, -1.3, 760, 200, '## Run this once\nIt creates the tabs in your Google Sheet and fills them.\n1. Open **Settings** and type your own admin password (11 characters or more).\n2. Click **Execute workflow**.\n3. Clear the password from **Settings** and save.\n\nRunning it again never overwrites your edits or passwords.');
node('Start here', 'n8n-nodes-base.manualTrigger', 1, 0, 0, {});
node('Settings', 'n8n-nodes-base.set', 3.4, 1, 0, { mode: 'manual', assignments: { assignments: [{ id: 'a1', name: 'adminPassword', value: '', type: 'string' }] }, options: {} });
google('Look at the sheet', 2, 0, { method: 'GET', url: API + '?fields=sheets.properties(sheetId,title)', options: { timeout: 30000 } });
code('Plan missing tabs', 3, 0, STORE_SRC + `\nconst requests = STORE.setupRequests($json.sheets);\nreturn [{ json: { needed: requests.length > 0, requests } }];`, false);
iff('Tabs missing?', 4, 0, '$json.needed === true');
google('Create tabs', 5, -.8, { method: 'POST', url: API + ':batchUpdate', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ requests: $json.requests }) }}', options: { timeout: 60000 } });
code('Build content and demo history', 6, 0, `const KB = ${DATA};\nreturn [{ json: { payload: { adminPassword: $('Settings').first().json.adminPassword, kb: KB, seed: RASHID.seed(KB, Date.now(), 156) } } }];`);
db('Load content', 7, 0, 'install', '$json.payload');
chain('Start here', 'Settings', 'Look at the sheet', 'Plan missing tabs', 'Tabs missing?', 'Create tabs', 'Build content and demo history', 'Load content'); link('Tabs missing?', 'Build content and demo history', 1);
save('00', true, { purpose: 'Creates the tabs, loads content, accounts and 156 synthetic conversations. Run once by hand; do not publish.', input: 'adminPassword in the Settings node', output: 'Counts of loaded records' });

/* 01 */
start();
note(-.2, -2.2, 900, 170, '## Main conversation\nChecks the session, removes sensitive data, understands the message, sends it to one specialist, opens a case if needed, optionally improves the wording with AI, saves, replies.');
hook('Chat request', 'rashid/chat', 0, 0); sub('Called by voice', 0, 1);
code('Validate and redact', 1, 0, `const b = $json.body || $json, d = RASHID.redact(String(b.message || ''));\nreturn [{ json: { req: { sessionToken: String(b.sessionToken || ''), staffToken: String(b.staffToken || ''), messageId: String(b.messageId || ''), text: d.text, labels: RASHID.classify(d.text) }, found: d.found } }];`);
db('Begin turn', 2, 0, 'begin_turn', '$json.req');
iff('New turn?', 3, 0, '$json.r.ok === true && $json.r.duplicate !== true');
code('Return saved or error', 4, 1.4, `const r = $json.r; return [{ json: r.duplicate ? { ok: true, ...r.response, duplicate: true } : r }];`, false);
code('Understand message', 4, 0, `const r = $json.r, v = $('Validate and redact').first().json;\nconst ctx = { conversationId: r.conversationId, messageId: r.messageId, audience: r.audience, mode: r.mode, ai: r.ai, text: v.req.text, found: v.found, state: r.state, products: r.products, kb: r.kb };\nctx.useAi = ctx.ai.provider !== 'none' && !!ctx.ai.model && (ctx.audience !== 'employee' || ctx.ai.internal_ok);\nconst u = RASHID.understand(ctx.text, r.state, { audience: r.audience, products: r.products });\nconst ask = ctx.useAi && u.intent === 'search';\nreturn [{ json: { ctx, u, ask, ai: ask ? { ...ctx.ai, ...RASHID.aiIntentPrompt(ctx.text, r.products) } : null } }];`);
iff('Ask AI what was meant?', 5, 0, '$json.ask === true');
call('AI: find the intent', '16', 6, -1, { onError: 'continueRegularOutput' });
code('Apply AI intent', 7, -1, `const p = $('Understand message').first().json, u = RASHID.reunderstand(p.u, $json.text, p.ctx.state, { audience: p.ctx.audience, products: p.ctx.products });\nreturn [{ json: { ctx: p.ctx, u } }];`);
sw('Choose specialist', 8, 0, '$json.u.specialist', ['product', 'policy', 'fee', 'calculator']);
call('Product specialist', '02', 9, -1.5); call('Policy specialist', '03', 9, -.6); call('Fee specialist', '04', 9, .3); call('Calculator', '10', 9, 1.2);
code('Load general content', 9, 2.1, 'return [{ json: { r: { ...$json.ctx.kb, docs: [] } } }];', false);
code('General reply', 10, 2.1, `const p = $('Choose specialist').first().json, kb = RASHID.filterKb($json.r, p.ctx.mode, p.ctx.audience);\nreturn [{ json: { ctx: p.ctx, u: p.u, a: RASHID.specialists.general(p.u, kb) } }];`);
sw('Case needed?', 11, 0, "$json.a.action ? $json.a.action.kind : 'none'", ['lead', 'complaint', 'recovery', 'urgent', 'escalation']);
call('Sales lead', '11', 12, -1.5); call('Complaint or recovery', '12', 12, -.5); call('Urgent or human help', '09', 12, .5);
code('Finish reply', 13, 0, `const p = $json, a = RASHID.finish(p.a, p.ref, p.ctx.found);\nif (a.action) { delete a.action.phone; delete a.action.contact_note; }\na.handoff = p.ref ? { reference: p.ref, status: 'pending_external_delivery' } : null; a.wording = 'rules';\nconst useAi = p.ctx.useAi && !a.internal && !(p.u.intent === 'fraud');\nreturn [{ json: { ctx: p.ctx, a, useAi, ai: useAi ? { ...p.ctx.ai, ...RASHID.aiPrompt(a, p.ctx.text) } : null } }];`);
iff('Improve wording with AI?', 14, 0, '$json.useAi === true');
call('AI: improve wording', '16', 15, -1, { onError: 'continueRegularOutput' });
code('Check AI wording', 16, -1, `const p = $('Finish reply').first().json;\nif (RASHID.aiAccept($json.text, p.a)) { p.a.reply = String($json.text).trim(); p.a.wording = 'ai'; } else p.a.wording = $json.text ? 'ai_rejected' : 'ai_unavailable';\nreturn [{ json: p }];`);
code('Prepare save', 17, 0, `const { ctx, a } = $json, cal = (a.components || []).find(c => c.type === 'calculator') || null;\nconst response = { messageId: ctx.messageId, conversationId: ctx.conversationId, reply: a.reply, detectedLanguage: a.lang, direction: a.dir, intent: a.intent, components: a.components, productCards: (a.components || []).filter(c => c.type === 'products').flatMap(c => c.items.map(i => i.id)), sources: a.sources, suggestedReplies: a.suggestions, handoff: a.handoff, wording: a.wording, mode: ctx.mode };\nreturn [{ json: { conversationId: ctx.conversationId, messageId: ctx.messageId, response, events: a.events, topic: a.topic, lang: a.lang, state: a.state, calculation: cal } }];`, false);
db('Save turn', 18, 0, 'save_turn', '$json');
code('Reply', 20, 0, `return [{ json: { ok: true, ...$('Save turn').first().json.r } }];`, false);
link('Called by voice', 'Validate and redact'); chain('Chat request', 'Validate and redact', 'Begin turn', 'New turn?', 'Understand message', 'Ask AI what was meant?', 'AI: find the intent', 'Apply AI intent', 'Choose specialist');
link('New turn?', 'Return saved or error', 1); link('Ask AI what was meant?', 'Choose specialist', 1);
['Product specialist', 'Policy specialist', 'Fee specialist', 'Calculator', 'Load general content'].forEach((n, i) => { link('Choose specialist', n, i); if (i < 4) link(n, 'Case needed?'); }); chain('Load general content', 'General reply', 'Case needed?');
link('Case needed?', 'Sales lead', 0); link('Case needed?', 'Complaint or recovery', 1); link('Case needed?', 'Complaint or recovery', 2); link('Case needed?', 'Urgent or human help', 3); link('Case needed?', 'Urgent or human help', 4); link('Case needed?', 'Finish reply', 5);
['Sales lead', 'Complaint or recovery', 'Urgent or human help'].forEach(n => link(n, 'Finish reply'));
chain('Finish reply', 'Improve wording with AI?', 'AI: improve wording', 'Check AI wording', 'Prepare save', 'Save turn', 'Reply'); link('Improve wording with AI?', 'Prepare save', 1);
hook('Start session', 'rashid/session', 0, 3.4); code('Read session request', 1, 3.4, `const b = $json.body || {}; return [{ json: { staffToken: String(b.staffToken || ''), locale: b.locale === 'en' ? 'en' : 'ar' } }];`, false);
db('Create session', 2, 3.4, 'start_session', '$json'); code('Welcome', 3, 3.4, `const r = $json.r; return [{ json: r.ok ? { ...r, welcome: RASHID.welcome(r.audience, r.locale) } : r }];`); chain('Start session', 'Read session request', 'Create session', 'Welcome');
hook('History, feedback, status', 'rashid/extra', 0, 4.5); code('Read extra request', 1, 4.5, `const b = $json.body || {}, ok = ['history', 'feedback', 'task_status', 'event'];\nreturn [{ json: { action: ok.includes(b.action) ? b.action : 'none', sessionToken: String(b.sessionToken || ''), staffToken: String(b.staffToken || ''), messageId: String(b.messageId || ''), rating: String(b.rating || ''), type: String(b.type || ''), productId: String(b.productId || '') } }];`, false);
db('Run extra request', 2, 4.5, 'chat_extra', '$json'); code('Extra reply', 3, 4.5, 'return [{ json: $json.r }];', false); chain('History, feedback, status', 'Read extra request', 'Run extra request', 'Extra reply');
save('01', true, { purpose: 'Chat orchestrator, sessions, history and feedback', input: 'sessionToken, staffToken?, messageId, message', output: 'Chat response (docs/API.md)' });

/* 02 03 04 */
[['02', 'product', 'none', 'Needs discovery, recommendation, comparison and employee coaching'], ['03', 'policy', 'docs', 'Authorized policy and procedure answers'], ['04', 'fee', 'none', 'Tariff lookup and exact fee calculation']].forEach(([n, s, need, purpose]) => {
  start(); sub('Request', 0, 0); code('Load permitted content', 1, 0, `return [{ json: { r: { ...$json.ctx.kb${need === 'docs' ? '' : ', docs: []'} } } }];`, false);
  code('Specialist', 2, 0, `const p = $('Request').first().json, kb = RASHID.filterKb($json.r, p.ctx.mode, p.ctx.audience);\nreturn [{ json: { ctx: p.ctx, u: p.u, a: RASHID.specialists.${s}(p.u, kb) } }];`); chain('Request', 'Load permitted content', 'Specialist'); save(n, true, { purpose, input: 'ctx, u', output: 'ctx, u, a' });
});

/* 05 */
start(); note(-.2, -1.2, 760, 130, '## Website check once a day\nReads only the allowlisted KIB pages. A change goes to the review list. It never changes a product or fee by itself.');
every('Every day', 0, 0, { field: 'days', daysInterval: 1, triggerAtHour: 6, triggerAtMinute: 10 }); sub('Sync now', 0, 1);
db('Pages to check', 1, 0, 'watch_pages');
code('Allow KIB pages only', 2, 0, `return $json.r.items.map(i => ({ json: i })).filter(i => /^https:\\/\\/(www\\.)?kib\\.com\\.kw\\//.test(i.json.url || ''));`, false);
node('Read page', 'n8n-nodes-base.httpRequest', 4.2, 3, 0, { method: 'GET', url: '={{ $json.url }}', options: { timeout: 20000, response: { response: { responseFormat: 'text', outputPropertyName: 'html', fullResponse: true, neverError: true } }, batching: { batch: { batchSize: 1, batchInterval: 2000 } } } }, { onError: 'continueRegularOutput' });
code('Extract text', 4, 0, `const src = $('Allow KIB pages only').all();\nreturn $input.all().map((i, n) => { const j = i.json, id = src[n].json.id; const html = String(j.html || j.body || ''), text = html.replace(/<(script|style|noscript)[\\s\\S]*?<\\/\\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\\s+/g, ' ').trim(); const ok = Number(j.statusCode) === 200 && text.length > 300;\n return { json: { id, success: ok, text: ok ? text : '', error: ok ? null : 'HTTP ' + (j.statusCode || 'no response') + (text.length <= 300 ? ', no readable text' : '') } }; });`, false);
db('Record result', 5, 0, 'sync_result', '$json'); code('Summary', 6, 0, `const r = $input.all().map(i => i.json.r.result); return [{ json: { ok: true, checked: r.length, changed: r.filter(x => x === 'changed').length, failed: r.filter(x => x === 'failed').length } }];`, false);
link('Sync now', 'Pages to check'); chain('Every day', 'Pages to check', 'Allow KIB pages only', 'Read page', 'Extract text', 'Record result', 'Summary');
save('05', false, { purpose: 'Checks KIB pages for changes', input: 'none', output: 'checked, changed, failed' });

/* 06 */
start(); hook('Upload document', 'rashid/documents', 0, 0); code('Read document text', 1, 0, `const b = $json.body || {}, r = RASHID.parseDoc(b.text); r.doc.demo = b.official !== true;\nreturn [{ json: { bad: r.errors, req: { token: String(b.token || ''), action: 'kb_save', args: { kind: 'docs', body: r.doc } } } }];`);
iff('Complete?', 2, 0, '$json.bad.length === 0'); db('Save for approval', 3, 0, 'admin', '$json.req'); code('Saved', 4, 0, 'return [{ json: $json.r }];', false); code('Missing parts', 3, 1, `return [{ json: { ok: false, error: 'missing', missing: $json.bad } }];`, false);
chain('Upload document', 'Read document text', 'Complete?', 'Save for approval', 'Saved'); link('Complete?', 'Missing parts', 1); save('06', true, { purpose: 'Policy and procedure upload; waits for administrator approval', input: 'token, text, official', output: 'version' });

/* 07 */
start(); every('Every 6 hours', 0, 0, { field: 'hours', hoursInterval: 6 }); sub('Run now', 0, 1); note(-.2, -1.2, 700, 110, 'Messages are labelled as they arrive. This catches any that were missed.');
db('Unlabelled messages', 1, 0, 'unlabelled');
code('Label messages', 2, 0, `return [{ json: { items: ($json.r.items || []).map(m => ({ id: m.id, labels: RASHID.classify(m.text) })) } }];`); db('Save labels', 3, 0, 'apply_labels', '$json');
link('Run now', 'Unlabelled messages'); chain('Every 6 hours', 'Unlabelled messages', 'Label messages', 'Save labels'); save('07', true, { purpose: 'Labels abuse, dissatisfaction, complaints and neutral criticism', input: 'none', output: 'labelled' });

/* 08 */
start(); every('Every 6 hours', 0, 0, { field: 'hours', hoursInterval: 6 });
db('Yesterday and today', 1, 0, 'day_rows');
code('Calculate', 2, 0, `return $json.r.days.map(d => ({ json: { day: d.day, mode: d.mode, body: RASHID.metrics(d.rows) } }));`);
db('Save daily figures', 3, 0, 'save_report', '$json');
db('Apply retention', 4, 0, 'apply_retention', null, true); chain('Every 6 hours', 'Yesterday and today', 'Calculate', 'Save daily figures', 'Apply retention'); save('08', false, { purpose: 'Daily figures and retention', input: 'none', output: 'none' });

/* 09 */
start(); node('Any workflow failed', 'n8n-nodes-base.errorTrigger', 1, 0, 0, {}); code('Safe summary', 1, 0, `const j = $json; return [{ json: { workflow: (j.workflow || {}).name || 'unknown', node: ((j.execution || {}).lastNodeExecuted) || null, message: String(((j.execution || {}).error || {}).message || '').replace(/\\d{6,}/g, '[number]').slice(0, 200) } }];`, false);
db('Record failure', 2, 0, 'workflow_error', '$json');
chain('Any workflow failed', 'Safe summary', 'Record failure');
const taskFlow = (y, extra = '') => { sub('Request', 0, y); code('Prepare case', 1, y, `const { ctx, u, a } = $json, x = a.action;\nreturn [{ json: { kind: x.kind, conversationId: ctx.conversationId, product_id: x.product_id || null, summary: x.summary, idemKey: ctx.conversationId + '|' + x.kind + '|' + ${extra || 'ctx.messageId'}, consent: x.consent === true, phone: x.phone || '', detail: x.kind === 'lead' ? { phone: x.phone, contact_note: x.contact_note, language: a.lang, needs: x.needs, calculation: x.calc ? { amount: x.calc.amount, months: x.calc.months, rule: x.calc.rule_id } : null, requested: 'Call back' } : { language: a.lang } } }];`, false); db('Create case', 2, y, 'create_task', '$json'); code('Add reference', 3, y, `const p = $('Request').first().json, r = $json.r; if (!r.ok) throw new Error('Case was not created: ' + r.error); return [{ json: { ...p, ref: r.ref } }];`, false); chain('Request', 'Prepare case', 'Create case', 'Add reference'); };
taskFlow(1.5); save('09', true, { purpose: 'Records workflow failures; urgent security and human help cases', input: 'ctx, u, a', output: 'ctx, u, a, ref' });
start(); note(-.2, -1.2, 700, 130, '## Sales leads\nThe store refuses a lead without consent and a phone number. One lead per product per conversation.'); taskFlow(0, "(x.product_id || 'none')"); save('11', true, { purpose: 'Creates one lead after consent', input: 'ctx, u, a', output: 'ctx, u, a, ref' });
start(); note(-.2, -1.2, 700, 130, '## Complaints and service recovery\nA recovery alert is an internal review. A complaint gets a reference, but it is not a formal registration.'); taskFlow(0); save('12', true, { purpose: 'Records complaints and recovery alerts', input: 'ctx, u, a', output: 'ctx, u, a, ref' });

/* 10 */
start(); sub('From chat', 0, 0); code('Load active rules', 1, 0, 'return [{ json: { r: { ...$json.ctx.kb, docs: [] } } }];', false); code('Calculator reply', 2, 0, `const p = $('From chat').first().json, kb = RASHID.filterKb($json.r, p.ctx.mode, p.ctx.audience);\nreturn [{ json: { ctx: p.ctx, u: p.u, a: RASHID.specialists.calculator(p.u, kb) } }];`); chain('From chat', 'Load active rules', 'Calculator reply');
hook('Slider moved', 'rashid/calculator', 0, 1.5); code('Read inputs', 1, 1.5, `const b = $json.body || {}, i = b.input || {}, n = v => v === null || v === undefined || v === '' ? null : Number(v);\nreturn [{ json: { action: 'calc_begin', sessionToken: String(b.sessionToken || ''), staffToken: String(b.staffToken || ''), ruleId: String(b.ruleId || ''), selected: b.selected === true, input: { amount: n(i.amount), months: n(i.months), salary: n(i.salary), obligations: n(i.obligations) }, seq: b.seq || null } }];`, false);
db('Check session and rule', 2, 1.5, 'chat_extra', "{ action: $json.action, sessionToken: $json.sessionToken, staffToken: $json.staffToken, ruleId: $json.ruleId }"); code('Calculate', 3, 1.5, `const q = $('Read inputs').first().json, r = $json.r; if (!r.ok || !r.rule) return [{ json: { good: false, out: { ok: false, error: r.error || 'rule_unavailable', seq: q.seq } } }];\nconst result = RASHID.calculate(r.rule, q.input);\nreturn [{ json: { good: result.ok, out: { ok: true, seq: q.seq, result, rule: r.rule }, save: { action: 'calc_save', sessionToken: q.sessionToken, staffToken: q.staffToken, selected: q.selected, rule: r.rule, result, calc: { kind: r.rule.kind, rule_id: r.rule.id, amount: q.input.amount, months: q.input.months } } } }];`);
iff('Valid?', 4, 1.5, '$json.good === true'); db('Save scenario', 5, 1.5, 'chat_extra', '$json.save'); code('Return result', 6, 1.5, `return [{ json: $('Calculate').first().json.out }];`, false); chain('Slider moved', 'Read inputs', 'Check session and rule', 'Calculate', 'Valid?', 'Save scenario', 'Return result'); link('Valid?', 'Return result', 1);
save('10', true, { purpose: 'Calculator in chat and slider requests', input: 'sessionToken, ruleId, input', output: 'result' });

/* 13 */
start(); every('Sunday morning', 0, 0, { field: 'weeks', weeksInterval: 1, triggerAtDay: [0], triggerAtHour: 7, triggerAtMinute: 40 }); db('Employee conversations', 1, 0, 'learning_rows');
code('Find team patterns', 2, 0, `return RASHID.learning($json.r.rows, $json.r.min_group).filter(t => !t.hidden && t.conversations >= 10).map(t => ({ json: { kind: 'learning', summary: 'Provisional team learning need: ' + t.team + ' / ' + t.top, detail: { ...t, provisional: true, reason: 'Weekly pattern; frequent questions do not prove weak knowledge' }, idemKey: 'learn|' + t.team + '|' + t.top + '|' + new Date().toISOString().slice(0, 10) } }));`); db('Create for review', 3, 0, 'create_task', '$json'); chain('Sunday morning', 'Employee conversations', 'Find team patterns', 'Create for review');
save('13', true, { purpose: 'Weekly provisional team learning needs, held for review', input: 'none', output: 'none' });

/* 14 */
start(); note(-.2, -1.3, 760, 150, '## Delivery and deadlines\nMarks overdue cases. Sends a case only if an administrator set an https address for its queue. It counts as delivered only when the other system returns a **receiptId**.');
every('Every hour', 0, 0, { field: 'hours', hoursInterval: 1 }); db('Overdue and ready to send', 1, 0, 'delivery_due'); code('One per case', 2, 0, `return ($json.r.items || []).map(i => ({ json: i }));`, false);
node('Send to department system', 'n8n-nodes-base.httpRequest', 4.2, 3, 0, { method: 'POST', url: '={{ $json.url }}', sendHeaders: true, headerParameters: { parameters: [{ name: 'Idempotency-Key', value: '={{ $json.payload.idempotencyKey }}' }] }, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.payload) }}', options: { timeout: 15000, response: { response: { fullResponse: true, neverError: true, responseFormat: 'json' } } } }, { onError: 'continueRegularOutput' });
code('Read receipt', 4, 0, `const s = $('One per case').all(); return $input.all().map((i, n) => { const j = i.json, b = j.body || {}, ok = j.statusCode >= 200 && j.statusCode < 300; return { json: { id: s[n].json.id, status: j.statusCode || 0, receipt: ok && b.receiptId ? String(b.receiptId) : '', detail: ok ? (b.receiptId ? 'acknowledged' : 'no receiptId returned') : 'not accepted' } }; });`, false);
db('Record attempt', 5, 0, 'delivery_result', '$json'); chain('Every hour', 'Overdue and ready to send', 'One per case', 'Send to department system', 'Read receipt', 'Record attempt'); save('14', true, { purpose: 'Delivery retries and SLA monitoring', input: 'none', output: 'none' });

/* 15 */
start(); note(-.2, -1.2, 760, 130, '## Voice\nReceives only finished sentences from the browser, never audio. Uses the same conversation as typed chat.'); hook('Finished sentence', 'rashid/voice', 0, 0);
code('Read sentence', 1, 0, `const b = $json.body || {}; return [{ json: { sessionToken: b.sessionToken, staffToken: b.staffToken, messageId: b.messageId, message: b.message } }];`, false); call('Same conversation as chat', '01', 2, 0); code('Add short speech', 3, 0, `return [{ json: { ...$json, say: $json.ok ? RASHID.speech($json.reply) : '' } }];`); chain('Finished sentence', 'Read sentence', 'Same conversation as chat', 'Add short speech');
save('15', true, { purpose: 'Voice turns through the same conversation', input: 'sessionToken, messageId, message', output: 'Chat response plus say' });

/* 16 */
start(); note(-.2, -1.6, 820, 210, '## Optional AI\nOff until an administrator turns it on in Settings. To use it, create a **Header Auth** credential named **Rashid AI key**:\n- OpenAI: name `Authorization`, value `Bearer YOUR_KEY`\n- Anthropic: name `x-api-key`, value `YOUR_KEY`\n\nThen choose the provider and model in the admin Settings page.'); sub('Request', 0, 0);
code('Build request', 1, 0, `const a = $json.ai; if (!a || !['openai', 'anthropic'].includes(a.provider)) throw new Error('AI is off');\nconst body = a.provider === 'openai' ? { model: a.model, max_completion_tokens: 1500, messages: [{ role: 'system', content: a.system }, { role: 'user', content: a.user }] } : { model: a.model, max_tokens: 1500, system: a.system, messages: [{ role: 'user', content: a.user }] };\nreturn [{ json: { url: a.provider === 'openai' ? 'https://api.openai.com/v1/chat/completions' : 'https://api.anthropic.com/v1/messages', body } }];`, false);
node('AI provider', 'n8n-nodes-base.httpRequest', 4.2, 2, 0, { method: 'POST', url: '={{ $json.url }}', authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendHeaders: true, headerParameters: { parameters: [{ name: 'anthropic-version', value: '2023-06-01' }] }, sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.body) }}', options: { timeout: 20000 } });
code('Read text', 3, 0, `const j = $json, t = j.choices ? ((j.choices[0] || {}).message || {}).content : (j.content || []).filter(x => x.type === 'text').map(x => x.text).join(''); return [{ json: { text: t || '', tokens: j.usage || null } }];`, false); chain('Request', 'Build request', 'AI provider', 'Read text'); save('16', true, { purpose: 'Optional OpenAI or Anthropic wording', input: 'ai', output: 'text' });

/* 17 */
start(); hook('Sign in', 'rashid/login', 0, 0); code('Read sign in', 1, 0, `const b = $json.body || {}; return [{ json: { username: String(b.username || '').slice(0, 60), password: String(b.password || '').slice(0, 200) } }];`, false); db('Check password', 2, 0, 'login', '$json'); code('Sign in result', 3, 0, 'return [{ json: $json.r }];', false); chain('Sign in', 'Read sign in', 'Check password', 'Sign in result');
hook('Admin request', 'rashid/admin', 0, 1.5); code('Read admin request', 1, 1.5, `const b = $json.body || {}; return [{ json: { token: String(b.token || ''), action: String(b.action || '').slice(0, 40), args: b.args && typeof b.args === 'object' ? b.args : {} } }];`, false); db('Check role and run', 2, 1.5, 'admin', '$json'); sw('Next', 3, 1.5, "$json.r.run === 'sync' ? 'sync' : 'reply'", ['sync']);
call('Check website now', '05', 4, 1); code('Admin reply', 5, 1.5, `const j = $json, r = j.r; if (!r) return [{ json: j }];\nif (r.compute === 'metrics') return [{ json: { ok: true, mode: r.mode, refreshed: r.refreshed, freshness: r.freshness, metrics: RASHID.metrics(r.rows, r.filters) } }];\nif (r.compute === 'learning') return [{ json: { ok: true, teams: RASHID.learning(r.rows, r.min_group) } }];\nreturn [{ json: r }];`); chain('Admin request', 'Read admin request', 'Check role and run', 'Next', 'Check website now', 'Admin reply'); link('Next', 'Admin reply', 1);
save('17', true, { purpose: 'Staff sign-in and all admin pages; the role is checked in the store', input: 'token, action, args', output: 'per action' });

/* 18 */
start(); note(-.2, -1.6, 900, 210, '## Google Sheets store\nThe only workflow that reads or writes the Google Sheet. It loads the tabs a request needs, applies the rules (sign-in, roles, cases), then sends all changes in one update.\n\nDo not sort, move or delete rows in the sheet while Rashid is running.');
sub('Request', 0, 0); code('Choose tabs', 1, 0, STORE_SRC + `\nconst items = $input.all().map(i => ({ fn: i.json.fn, p: i.json.p })), names = STORE.tabs(items);\nreturn [{ json: { items, names, query: names.map(n => 'ranges=' + n).join('&') } }];`, false);
google('Read tabs', 2, 0, { method: 'GET', url: '=' + API + '/values:batchGet?valueRenderOption=UNFORMATTED_VALUE&majorDimension=ROWS&{{ $json.query }}', options: { timeout: 30000 } });
node('Random data', 'n8n-nodes-base.crypto', 1, 3, 0, { action: 'generate', dataPropertyName: 'random', encodingType: 'hex', stringLength: 512 });
code('Apply rules', 4, 0, STORE_SRC + `\nconst q = $('Choose tabs').first().json, now = Date.now(), o = STORE.run(q.items, q.names, $json.valueRanges || [], $json.random, now, $execution.id);\nreturn [{ json: { changed: o.requests.length > 0, requests: o.requests, results: o.results } }];`, false);
iff('Anything to save?', 5, 0, '$json.changed === true');
google('Save changes', 6, -.8, { method: 'POST', url: API + ':batchUpdate', sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify({ requests: $json.requests }) }}', options: { timeout: 60000 } });
code('Result', 7, 0, `return $('Apply rules').first().json.results.map(r => ({ json: { r } }));`, false);
chain('Request', 'Choose tabs', 'Read tabs', 'Random data', 'Apply rules', 'Anything to save?', 'Save changes', 'Result'); link('Anything to save?', 'Result', 1);
save('18', true, { purpose: 'Reads and writes the Google Sheet; sign-in, roles and case rules', input: 'fn, p', output: 'r' });

const order = ['18', '09', '16', '07', '05', '02', '03', '04', '10', '11', '12', '01', '15', '06', '08', '13', '14', '17', '00'];
manifest.sort((a, b) => order.indexOf(a.file.slice(0, 2)) - order.indexOf(b.file.slice(0, 2)));
fs.writeFileSync(path.join(__dirname, 'n8n/workflow-manifest.json'), JSON.stringify({ storage: 'Google Sheets', importOrder: manifest }, null, 2));
if (fs.existsSync(path.join(__dirname, 'src/app.html'))) {
  const esc = s => s.replace(/<\/script/gi, '<\\/script');
  fs.writeFileSync(path.join(__dirname, 'console.html'), R('src/app.html').replace("API_BASE: ''", "API_BASE: 'https://kib-n8n.coded.kw/webhook/rashid'").replace('/*__ENGINE__*/', () => esc(ENGINE)).replace('/*__DATA__*/null', () => esc(DATA)));
}
console.log(manifest.length + ' workflows built');
