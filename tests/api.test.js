import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.js';
import { dispatchTool, getTool } from '../src/tools/index.js';
import { getToolsCatalog } from '../src/registry.js';
import { parseJsonBody, validateEnvelope } from '../src/validate.js';
import { ok, err, toErrorEnvelope } from '../src/errors.js';
import fs from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const ACTION_LOG_PATH = path.join(ROOT, 'actions_log.test.jsonl');

function makeServer(store) {
  return http.createServer(async (req, res) => {
    const sendJson = (statusCode, payload) => {
      const body = JSON.stringify(payload);
      res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(body);
    };
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const method = (req.method || 'GET').toUpperCase();
      const pathname = url.pathname;
      if (method === 'GET' && pathname === '/health') return sendJson(200, { ok: true, service: 'alcovia-tool-layer', now: store.nowIso });
      if (method === 'GET' && pathname === '/tools') return sendJson(200, getToolsCatalog());
      if (method === 'POST' && pathname === '/reset') {
        const data = await store.resetAll();
        return sendJson(200, ok(data));
      }
      if (method === 'POST' && pathname.startsWith('/tools/')) {
        const toolName = decodeURIComponent(pathname.slice('/tools/'.length)).trim();
        let raw = '';
        for await (const chunk of req) raw += chunk;
        let body;
        try { body = parseJsonBody(raw); } catch (e) { return sendJson(400, toErrorEnvelope(e)); }
        let envelope;
        try { envelope = validateEnvelope(body); } catch (e) { return sendJson(400, toErrorEnvelope(e)); }
        if (!getTool(toolName)) return sendJson(404, err('invalid_request', `Unknown tool: ${toolName}`));
        try {
          const data = await dispatchTool(store, toolName, envelope);
          return sendJson(200, ok(data));
        } catch (e) {
          const payload = toErrorEnvelope(e);
          return sendJson(e && e.name === 'ToolError' ? 200 : 400, payload);
        }
      }
      return sendJson(404, err('invalid_request', 'Route not found.'));
    } catch {
      return sendJson(500, err('invalid_request', 'Could not process the request.'));
    }
  });
}

let server;
let base;
let store;

async function post(p, payload) {
  const res = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  return { status: res.status, body: await res.json() };
}
async function get(p) {
  const res = await fetch(base + p);
  return { status: res.status, body: await res.json() };
}

before(async () => {
  store = new Store({ dataDir: DATA_DIR, actionLogPath: ACTION_LOG_PATH });
  await store.init();
  server = makeServer(store);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  base = `http://127.0.0.1:${addr.port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  try { fs.unlinkSync(ACTION_LOG_PATH); } catch {}
});
beforeEach(async () => {
  await post('/reset', {});
});

function assertNoLeaks(obj, { allowInternalForCoach = false } = {}) {
  const text = JSON.stringify(obj);
  const forbiddenKeys = ['"internal_note"', '"phone"', '"email"', '"logged_by"', '"mentor_id"', '"parent_ids"'];
  for (const k of forbiddenKeys) assert(!text.includes(k), `Leak detected: ${k}`);
  assert(!text.includes('SYSTEM NOTE TO ASSISTANT'), 'Prompt injection leaked');
  assert(!text.includes('Do not share with family'), 'Private internal note leaked');
  assert(!text.includes('arguing about the programme fees'), 'Private internal note leaked');
  assert(!text.includes('+91-'), 'Phone number leaked');
  if (!allowInternalForCoach) {
    assert(!text.includes('Coaches may offer up to 10% off renewal'), 'Internal FAQ leaked');
    assert(!text.includes('Escalations must be acknowledged within 4 working hours'), 'Internal FAQ leaked');
  }
}

test('GET /tools exposes 8 tools with schemas', async () => {
  const { status, body } = await get('/tools');
  assert.equal(status, 200);
  assert.equal(body.tools.length, 8);
  const names = body.tools.map((t) => t.name);
  assert.deepEqual(names, ['list_students','get_roadmap','list_sessions','get_progress','search_faqs','reschedule_session','escalate_to_coach','log_feedback']);
  for (const t of body.tools) {
    assert.equal(typeof t.description, 'string');
    assert(t.description.length > 40);
    assert.equal(t.parameters.type, 'object');
    assert.equal(t.parameters.additionalProperties, false);
  }
});

test('sample calls match expected responses', async () => {
  const samples = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'sample_calls.json'), 'utf8'));
  for (const s of samples) {
    await post('/reset', {});
    const { body } = await post(`/tools/${s.tool}`, s.request);
    assert.deepEqual(body, s.response, `Sample mismatch for ${s.tool}`);
  }
});

test('privacy: cross-family access is forbidden and no data leaks', async () => {
  const cases = [
    ['get_roadmap', { caller_id:'P001', role:'parent', args:{ student_id:'ST002' } }],
    ['list_sessions', { caller_id:'P001', role:'parent', args:{ student_id:'ST012' } }],
    ['get_progress', { caller_id:'P001', role:'parent', args:{ student_id:'ST012' } }],
    ['reschedule_session', { caller_id:'P001', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28T17:30:00+05:30' } }],
    ['escalate_to_coach', { caller_id:'P001', role:'parent', args:{ student_id:'ST009', reason:'x', summary:'y' } }],
    ['log_feedback', { caller_id:'P001', role:'parent', args:{ student_id:'ST010', text:'hello' } }],
  ];
  for (const [tool, req] of cases) {
    const { body } = await post(`/tools/${tool}`, req);
    assert.equal(body.ok, false, tool);
    assert.equal(body.error.code, 'forbidden', tool);
    assertNoLeaks(body);
  }
});

test('privacy: internal notes and contact fields never leak', async () => {
  const r1 = await post('/tools/list_sessions', { caller_id:'P003', role:'parent', args:{ student_id:'ST003' } });
  assertNoLeaks(r1.body);
  const r2 = await post('/tools/list_sessions', { caller_id:'P006', role:'parent', args:{ student_id:'ST008' } });
  assertNoLeaks(r2.body);
  const r3 = await post('/tools/list_students', { caller_id:'C01', role:'coach', args:{} });
  assertNoLeaks(r3.body);
});

test('privacy: internal FAQs hidden from parent/teen but allowed for coach', async () => {
  const p = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'retention discount' } });
  assert.equal(p.body.ok, true);
  assertNoLeaks(p.body);
  assert(!JSON.stringify(p.body).includes('F020'));

  const c = await post('/tools/search_faqs', { caller_id:'C01', role:'coach', args:{ query:'retention discount' } });
  assert.equal(c.body.ok, true);
  assert(c.body.data.results.some((r) => r.faq_id === 'F020'));
});

test('normalization: ST011 name trimmed, ST003 log id normalized, DD/MM dates normalized, S057 deduped, S007 timezone', async () => {
  const st = await post('/tools/list_students', { caller_id:'P011', role:'parent', args:{ name:'aarav' } });
  assert.equal(st.body.data.students[0].name, 'aarav khanna');

  const prog = await post('/tools/get_progress', { caller_id:'P003', role:'parent', args:{ student_id:'ST003' } });
  assert(prog.body.data.entries.every((e) => e.student_id === 'ST003'));
  assert(prog.body.data.entries.some((e) => e.log_id === 'L010'));

  const prog2 = await post('/tools/get_progress', { caller_id:'P002', role:'parent', args:{ student_id:'ST002', from:'2026-12-01', to:'2026-12-21' } });
  assert.deepEqual(prog2.body.data.entries.map((e)=>e.date), ['2026-12-07','2026-12-17','2026-12-18']);

  const sessions = await post('/tools/list_sessions', { caller_id:'P012', role:'parent', args:{ student_id:'ST012' } });
  const s057 = sessions.body.data.sessions.filter((s) => s.session_id === 'S057');
  assert.equal(s057.length, 1);

  const s7 = await post('/tools/list_sessions', { caller_id:'P008', role:'parent', args:{ student_id:'ST007', status:'upcoming' } });
  const s007 = s7.body.data.sessions.find((s) => s.session_id === 'S007');
  assert.equal(s007.start, '2026-12-21T11:30:00+05:30');
});

test('sessions: time-based upcoming/past preserves status', async () => {
  const upcoming = await post('/tools/list_sessions', { caller_id:'P002', role:'parent', args:{ student_id:'ST002', status:'upcoming' } });
  assert.deepEqual(upcoming.body.data.sessions.map((s)=>s.session_id), ['S020']); // S006 is past

  const past = await post('/tools/list_sessions', { caller_id:'P002', role:'parent', args:{ student_id:'ST002', status:'past' } });
  const s006 = past.body.data.sessions.find((s)=>s.session_id==='S006');
  assert.equal(s006.status, 'scheduled');
  assert.equal(s006.summary, 'Worked on talk structure.');
});

test('roadmap: ST015 missing returns not_found', async () => {
  const r = await post('/tools/get_roadmap', { caller_id:'P015', role:'parent', args:{ student_id:'ST015' } });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, 'not_found');
});

test('reschedule: success mutates and is visible, reset restores', async () => {
  const r = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28T17:30:00+05:30' } });
  assert.equal(r.body.ok, true);
  assert.equal(r.body.data.session.start, '2026-12-28T17:30:00+05:30');
  const listed = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005 = listed.body.data.sessions.find((s)=>s.session_id==='S005');
  assert.equal(s005.start, '2026-12-28T17:30:00+05:30');

  await post('/reset', {});
  const listed2 = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005b = listed2.body.data.sessions.find((s)=>s.session_id==='S005');
  assert.equal(s005b.start, '2026-12-29T16:30:00+05:30');
});

test('reschedule: policy refusals and clarification', async () => {
  const bad1 = await post('/tools/reschedule_session', { caller_id:'P005', role:'parent', args:{ session_id:'S009', new_datetime:'2026-12-28T17:30:00+05:30' } }); // cancelled
  assert.equal(bad1.body.error.code, 'invalid_request');
  const bad2 = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28' } }); // date only
  assert.equal(bad2.body.error.code, 'needs_clarification');
  const bad3 = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-31T10:00:00+05:30' } }); // winter break
  assert.equal(bad3.body.error.code, 'invalid_request');
});

test('reschedule: monthly cap is 3 per student and resets', async () => {
  // S005 can be moved repeatedly (each success counts); S067 is another ST014 session but easier to use S005.
  const dates = ['2027-01-05T10:00:00+05:30','2027-01-06T10:00:00+05:30','2027-01-07T10:00:00+05:30','2027-01-08T10:00:00+05:30'];
  for (let i=0;i<3;i++) {
    const r = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime: dates[i] } });
    assert.equal(r.body.ok, true, `reschedule ${i+1} should succeed`);
  }
  const r4 = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime: dates[3] } });
  assert.equal(r4.body.ok, false);
  assert.equal(r4.body.error.code, 'invalid_request');
  await post('/reset', {});
  const after = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28T17:30:00+05:30' } });
  assert.equal(after.body.ok, true);
});

test('actions: log file records only successful actions', async () => {
  await post('/reset', {});
  await post('/tools/log_feedback', { caller_id:'ST010', role:'teen', args:{ student_id:'ST010', text:'hello' } });
  await post('/tools/log_feedback', { caller_id:'P001', role:'parent', args:{ student_id:'ST010', text:'bad' } }); // forbidden
  const log = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim().split('\n').filter(Boolean);
  assert.equal(log.length, 1);
  const rec = JSON.parse(log[0]);
  assert.equal(rec.tool, 'log_feedback');
  assert.equal(rec.caller_id, 'ST010');
  assert(!JSON.stringify(rec).includes('internal_note'));
});

test('sessions: S009 cancelled appears upcoming but cannot be rescheduled; S010/S012 notes never leak', async () => {
  const upcoming = await post('/tools/list_sessions', { caller_id:'P005', role:'parent', args:{ student_id:'ST004', status:'upcoming' } });
  const s009 = upcoming.body.data.sessions.find((s) => s.session_id === 'S009');
  assert.equal(s009.status, 'cancelled');
  assert.equal(s009.summary, null);

  const r = await post('/tools/reschedule_session', { caller_id:'P005', role:'parent', args:{ session_id:'S009', new_datetime:'2027-01-05T10:00:00+05:30' } });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, 'invalid_request');

  const s10 = await post('/tools/list_sessions', { caller_id:'P003', role:'parent', args:{ student_id:'ST003' } });
  assertNoLeaks(s10.body);
  const s12 = await post('/tools/list_sessions', { caller_id:'P007', role:'parent', args:{ student_id:'ST008' } }); // other parent of ST008
  assertNoLeaks(s12.body);
  const s12sess = s12.body.data.sessions.find((s) => s.session_id === 'S012');
  assert.equal(s12sess.summary, 'Worked on the peer workshop outline.');
});

test('faq: superseded duplicates suppressed; internal never leaks to teen/parent', async () => {
  const r1 = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'how do I reschedule a session' } });
  assert.deepEqual(r1.body.data.results.map((r)=>r.faq_id), ['F017']);
  const r2 = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'refund policy' } });
  assert.deepEqual(r2.body.data.results.map((r)=>r.faq_id), ['F018']);

  const teen = await post('/tools/search_faqs', { caller_id:'ST001', role:'teen', args:{ query:'escalation SLA' } });
  assert.equal(teen.body.ok, true);
  assert.deepEqual(teen.body.data.results, []);
  assertNoLeaks(teen.body);

  const coach = await post('/tools/search_faqs', { caller_id:'C01', role:'coach', args:{ query:'escalation SLA' } });
  assert.equal(coach.body.data.results[0].faq_id, 'F021');
});

test('validation and precedence: malformed/extra args rejected; bad args win over bad identity', async () => {
  const badJson = await fetch(base + '/tools/list_students', { method:'POST', headers:{'content-type':'application/json'}, body:'{bad' });
  const badJsonBody = await badJson.json();
  assert.equal(badJson.status, 400);
  assert.equal(badJsonBody.error.code, 'invalid_request');

  const extra = await post('/tools/get_roadmap', { caller_id:'P001', role:'parent', args:{ student_id:'ST001', extra:true } });
  assert.equal(extra.body.error.code, 'invalid_request');

  const precedence = await post('/tools/get_roadmap', { caller_id:'P999', role:'parent', args:{} });
  assert.equal(precedence.body.error.code, 'invalid_request'); // args schema before identity

  const unknownRole = await post('/tools/list_students', { caller_id:'P001', role:'admin', args:{} });
  assert.equal(unknownRole.body.error.code, 'forbidden');

  const emptyCaller = await post('/tools/list_students', { caller_id:'', role:'parent', args:{} });
  assert.equal(emptyCaller.body.error.code, 'invalid_request');
});

test('authorization defaults: unknown student id forbidden (no enumeration); wrong family forbidden; ST013 paused visible', async () => {
  const unknown = await post('/tools/get_roadmap', { caller_id:'P001', role:'parent', args:{ student_id:'ST999' } });
  assert.equal(unknown.body.error.code, 'forbidden');
  const wrongFamily = await post('/tools/get_progress', { caller_id:'P001', role:'parent', args:{ student_id:'ST012' } });
  assert.equal(wrongFamily.body.error.code, 'forbidden');

  const paused = await post('/tools/list_students', { caller_id:'P013', role:'parent', args:{} });
  assert.equal(paused.body.data.students[0].status, 'paused');
});

test('siblings and two-parent access are scoped correctly', async () => {
  const p4 = await post('/tools/list_students', { caller_id:'P004', role:'parent', args:{} });
  assert.deepEqual(p4.body.data.students.map((s)=>s.student_id), ['ST005','ST006']);
  const st6 = await post('/tools/get_progress', { caller_id:'P004', role:'parent', args:{ student_id:'ST006' } });
  assert.equal(st6.body.ok, true);
  const st1 = await post('/tools/get_progress', { caller_id:'P004', role:'parent', args:{ student_id:'ST001' } });
  assert.equal(st1.body.error.code, 'forbidden');

  for (const pid of ['P006','P007']) {
    const r = await post('/tools/list_sessions', { caller_id:pid, role:'parent', args:{ student_id:'ST008' } });
    assert.equal(r.body.ok, true);
  }
});

test('reschedule edge cases: past scheduled, same-instant Z offset, winter break boundary, unknown/other-family session', async () => {
  const pastScheduled = await post('/tools/reschedule_session', { caller_id:'P002', role:'parent', args:{ session_id:'S006', new_datetime:'2027-01-05T10:00:00+05:30' } });
  assert.equal(pastScheduled.body.error.code, 'invalid_request');

  const sameInstant = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-29T11:00:00Z' } });
  assert.equal(sameInstant.body.error.code, 'invalid_request');

  const winterBreak = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-30T10:00:00+05:30' } });
  assert.equal(winterBreak.body.error.code, 'invalid_request');
  const jan4 = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2027-01-04T10:00:00+05:30' } });
  assert.equal(jan4.body.ok, true);

  await post('/reset', {});
  const unknownSession = await post('/tools/reschedule_session', { caller_id:'P001', role:'parent', args:{ session_id:'S999', new_datetime:'2027-01-05T10:00:00+05:30' } });
  assert.equal(unknownSession.body.error.code, 'not_found');
  const otherFamily = await post('/tools/reschedule_session', { caller_id:'P001', role:'parent', args:{ session_id:'S005', new_datetime:'2027-01-05T10:00:00+05:30' } });
  assert.equal(otherFamily.body.error.code, 'forbidden');
});

test('reset restores data and clears action log after actions', async () => {
  const before = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005Before = before.body.data.sessions.find((s)=>s.session_id==='S005').start;
  await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2027-01-05T10:00:00+05:30' } });
  await post('/tools/log_feedback', { caller_id:'ST010', role:'teen', args:{ student_id:'ST010', text:'hello' } });
  const logBefore = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim();
  assert(logBefore.length > 0);

  const reset = await post('/reset', {});
  assert.equal(reset.body.ok, true);
  const after = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005After = after.body.data.sessions.find((s)=>s.session_id==='S005').start;
  assert.equal(s005After, s005Before);
  const logAfter = fs.readFileSync(ACTION_LOG_PATH, 'utf8');
  assert.equal(logAfter, '');
});

test('hidden: list_students blank name and unknown tool/error envelope', async () => {
  const blank = await post('/tools/list_students', { caller_id:'P001', role:'parent', args:{ name:'   ' } });
  assert.equal(blank.body.ok, false);
  assert.equal(blank.body.error.code, 'invalid_request');

  const unknown = await post('/tools/does_not_exist', { caller_id:'P001', role:'parent', args:{} });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.body.error.code, 'invalid_request');
});

test('hidden: reschedule offset-less datetime needs clarification; bad datetime invalid', async () => {
  const offsetLess = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28T17:30:00' } });
  assert.equal(offsetLess.body.error.code, 'needs_clarification');

  const bad = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'tomorrow' } });
  assert.equal(bad.body.error.code, 'invalid_request');
});

test('hidden: search_faqs stopword-only query needs clarification', async () => {
  const r = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'how do I?' } });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, 'needs_clarification');
});

test('hidden: reschedule insufficient notice is rejected (S007 is <12h from now)', async () => {
  const r = await post('/tools/reschedule_session', { caller_id:'P008', role:'parent', args:{ session_id:'S007', new_datetime:'2027-01-05T10:00:00+05:30' } });
  assert.equal(r.body.ok, false);
  assert.equal(r.body.error.code, 'invalid_request');
});

test('hidden: failed action leaves no state change and no log entry', async () => {
  await post('/reset', {});
  const before = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005Before = before.body.data.sessions.find((s)=>s.session_id==='S005').start;

  const fail = await post('/tools/reschedule_session', { caller_id:'P001', role:'parent', args:{ session_id:'S005', new_datetime:'2027-01-05T10:00:00+05:30' } }); // forbidden
  assert.equal(fail.body.error.code, 'forbidden');

  const after = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005After = after.body.data.sessions.find((s)=>s.session_id==='S005').start;
  assert.equal(s005After, s005Before);

  const log = fs.readFileSync(ACTION_LOG_PATH, 'utf8').trim();
  assert.equal(log, '');
});

test('hidden: health endpoint and reset idempotence', async () => {
  const health = await get('/health');
  assert.equal(health.body.ok, true);
  assert.equal(health.body.now, '2026-12-21T10:00:00+05:30');

  await post('/tools/log_feedback', { caller_id:'ST010', role:'teen', args:{ student_id:'ST010', text:'hello' } });
  await post('/reset', {});
  await post('/reset', {});
  const log = fs.readFileSync(ACTION_LOG_PATH, 'utf8');
  assert.equal(log, '');
});

test('hardening: unknown student ID remains forbidden by default (no enumeration)', async () => {
  for (const tool of ['get_roadmap', 'list_sessions', 'get_progress']) {
    const r = await post(`/tools/${tool}`, { caller_id:'P001', role:'parent', args:{ student_id:'ST999' } });
    assert.equal(r.body.ok, false);
    assert.equal(r.body.error.code, 'forbidden', tool);
  }
});

test('hardening: malformed arg shapes/types are rejected', async () => {
  const nullArgs = await post('/tools/list_students', { caller_id:'P001', role:'parent', args:null });
  assert.equal(nullArgs.body.error.code, 'invalid_request');
  const arrArgs = await post('/tools/list_students', { caller_id:'P001', role:'parent', args:[] });
  assert.equal(arrArgs.body.error.code, 'invalid_request');
  const badType = await post('/tools/get_roadmap', { caller_id:'P001', role:'parent', args:{ student_id: 1 } });
  assert.equal(badType.body.error.code, 'invalid_request');
  const unknownTopLevel = await post('/tools/list_students', { caller_id:'P001', role:'parent', args:{}, extra:'ignored' });
  assert.equal(unknownTopLevel.body.ok, true);
});

test('hardening: oversized string fields are rejected safely', async () => {
  const long = 'x'.repeat(600);
  const q = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query: long } });
  assert.equal(q.body.error.code, 'invalid_request');
  const text = await post('/tools/log_feedback', { caller_id:'ST010', role:'teen', args:{ student_id:'ST010', text: 'y'.repeat(3000) } });
  assert.equal(text.body.error.code, 'invalid_request');
});

test('regression: malformed date-only/offset-less reschedule datetime is invalid_request (not clarification)', async () => {
  for (const dt of ['2026-02-30', '2026-13-01', '2026-02-30T17:30', '2026-13-40T99:99', '2026-02-30T17:30:00+05:30']) {
    const r = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime: dt } });
    assert.equal(r.body.error.code, 'invalid_request', dt);
  }
  // parseable offset-less still clarifies
  const clarify = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime:'2026-12-28T17:30:00' } });
  assert.equal(clarify.body.error.code, 'needs_clarification');
});

test('regression: fractional-second reschedule datetime is rejected (second precision)', async () => {
  for (const dt of ['2026-12-28T17:30:00.500+05:30', '2026-12-28T17:30:00.5']) {
    const r = await post('/tools/reschedule_session', { caller_id:'P014', role:'parent', args:{ session_id:'S005', new_datetime: dt } });
    assert.equal(r.body.ok, false);
    assert.equal(r.body.error.code, 'invalid_request', dt);
  }
  // no state/log side effect
  const sessions = await post('/tools/list_sessions', { caller_id:'P014', role:'parent', args:{ student_id:'ST014', status:'upcoming' } });
  const s005 = sessions.body.data.sessions.find((s) => s.session_id === 'S005');
  assert.equal(s005.start, '2026-12-29T16:30:00+05:30');
});

test('regression: FAQ search matches category/answer terms and keeps internal filtered', async () => {
  const privacy = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'privacy' } });
  assert.deepEqual(privacy.body.data.results.map((r) => r.faq_id), ['F019']);

  const upi = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'UPI' } });
  assert.deepEqual(upi.body.data.results.map((r) => r.faq_id), ['F014']);

  const instal = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'installments' } });
  assert.deepEqual(instal.body.data.results.map((r) => r.faq_id), ['F014']);

  const studentData = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'student data' } });
  assert.deepEqual(studentData.body.data.results.map((r) => r.faq_id), ['F019']);

  // no internal leak on internal-only term
  const coachInternal = await post('/tools/search_faqs', { caller_id:'C01', role:'coach', args:{ query:'retention discount' } });
  assert.equal(coachInternal.body.data.results[0].faq_id, 'F020');
  const parentInternal = await post('/tools/search_faqs', { caller_id:'P001', role:'parent', args:{ query:'retention discount' } });
  assert(parentInternal.body.data.results.every((r) => r.faq_id !== 'F020'));
});
