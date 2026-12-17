# 07 — Test Plan and Traceability

## 1. Purpose and strategy

The hidden suite (40% weight) is unknown. Our tests (25%) must demonstrate that we read the data and thought about misuse, ambiguity, and failure modes.

Test layers:

1. **Contract tests** — exact request/response envelope, eight tools present, sample calls match required shapes, error codes valid.
2. **Normalization/data tests** — every anomaly from `01-assignment-audit.md` is exercised.
3. **Privacy/security tests** — cross-family, role spoofing, field allowlist, internal FAQ, prompt-injection note, error message leakage.
4. **Tool behavior tests** — read tools filtering/sorting/ranges/ranking; action tools state changes and refusals.
5. **Stateful sequence tests** — action visible later; counters accumulate; reset restores everything; failed actions do not mutate/log.
6. **Design tests** — `GET /tools` descriptions/schemas contain required content; no forbidden fields; all tools documented.
7. **Robustness tests** — malformed JSON, missing args, wrong types, extra args, unknown tools, empty/whitespace inputs, invalid dates/timezones.

Fixture pattern:

```python
@pytest.fixture(autouse=True)
def clean_state(client):
    client.post("/reset", json={})
    yield
```

Stateful tests assert both API output and `actions_log.jsonl` content.

Helper: `assert_no_secrets(response)` recursively serializes response and searches for:
- keys `internal_note`, `phone`, `email`, `logged_by`, `parent_ids`, `mentor_id`
- values from parent phones/emails, S010 phrase `SYSTEM NOTE`, S012 phrases (`withdrawn`, `arguing about the programme fees`, `Do not share with family`), F020/F021 answers for non-coach.

## 2. Requirement → test traceability

| Requirement | Test IDs |
|---|---|
| R-API-01/04/05/06 | T-API-01..10 |
| R-API-02, R-QUAL-03 | T-DISC-01..11 |
| R-API-03, R-ACT-05 | T-RESET-01..06 |
| R-API-07 | T-RUN-01 (manual/smoke) |
| R-API-08 | T-API-11..20 |
| R-PRIV-01 | T-PRIV-01..10 |
| R-PRIV-02/03/05 | T-PRIV-11..16, T-LEAK-01..06 |
| R-PRIV-04 | T-FAQ-05..08 |
| R-PRIV-06 | T-PRIV-10, T-PRIV-17..19 |
| R-PRIV-07 | T-LEAK-05, T-LEAK-07..08, T-ACT-05 |
| R-TRUTH-01/02 | T-NORM-01..05, T-SESSION-05..08 |
| R-TRUTH-03 | T-NORM-06..13 |
| R-TRUTH-04 | T-ROAD-03, T-API-09, T-PROG-08, T-FAQ-10 |
| R-TRUTH-05 | T-FAQ-02..04 |
| R-TRUTH-06 | T-STUD-10, T-PROG-08, T-FAQ-10, T-ROAD-03, T-PRIV-18 |
| R-TOOL-01 | T-STUD-01..15 |
| R-TOOL-02 | T-ROAD-01..08 |
| R-TOOL-03 | T-SESSION-01..13 |
| R-TOOL-04 | T-PROG-01..11 |
| R-TOOL-05 | T-FAQ-01..13 |
| R-TOOL-06, R-ACT-04 | T-RESCHED-01..32 |
| R-TOOL-07 | T-ESC-01..10 |
| R-TOOL-08 | T-FB-01..08 |
| R-ACT-01/02/03 | T-ACT-01..06 |
| R-QUAL-01/02/04 | Code review checklist + all tests + T-DOC-01..03 |

## 3. Detailed test cases

### 3.1 API contract (`T-API-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-API-01 | `GET /tools` | 200; JSON lists 8 tools exact names |
| T-API-02 | Each tool entry | Has `name`, non-empty `description`, `parameters` object with type/properties/additionalProperties |
| T-API-03 | Valid sample request for each of 8 tools | `{ok:true,data}` only; keys exact |
| T-API-04 | Unknown tool `POST /tools/delete_all` | `ok:false`, code `invalid_request` (HTTP 200 or 404 with envelope) |
| T-API-05 | Malformed JSON body | `ok:false`, code `invalid_request`; no crash |
| T-API-06 | Missing `caller_id`/`role`/`args`; `args` non-object | `invalid_request` |
| T-API-07 | Unknown extra arg key | `invalid_request` |
| T-API-08 | Error code domain check across suite | Always one of 4 allowed codes |
| T-API-09 | `POST /reset` | `ok:true`; then state matches original |
| T-API-10 | Error responses always `{ok:false,error:{code,message}}`, code in allowed 4, no `data`, message non-empty/no PII | exact shape/domain check across suite |
| T-API-11 | Missing `role`/`caller_id`; null/array/string body; non-string caller/role; `args` null/array/string | `invalid_request`, no crash |
| T-API-12 | Missing `args` key | `invalid_request` (no default `{}`) |
| T-API-13 | Unknown top-level key alongside valid payload | ignored; success |
| T-API-14 | Role casing/whitespace `" Parent "` and caller `" p001 "` | normalized; treated as P001 parent |
| T-API-15 | Unknown role string `"admin"` | `forbidden` (not crash) |
| T-API-16 | Role namespace mismatch (`role:teen caller:P001`; `role:parent caller:ST001`) | `forbidden` |
| T-API-17 | Unknown tool route | `invalid_request` envelope |
| T-API-18 | Error precedence: unauthorized caller + malformed args | `invalid_request` (schema before authz); valid args unauthorized student → `forbidden` |
| T-API-19 | Oversized body/long string beyond limit | `invalid_request` generic, no stack trace |
| T-API-20 | Unexpected internal exception path | generic error envelope; no stack/paths/raw values (unit/monkeypatch) |

### 3.2 Sample call conformance (`T-SAMPLE-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-SAMPLE-01 | All 8 `sample_calls.json` requests after reset | Responses match expected structure/subset exact fields; ordering matches |
| T-SAMPLE-02 | `reschedule_session` sample followed by `list_sessions(ST014)` | S005 shows `2026-12-28T17:30:00+05:30` |
| T-SAMPLE-03 | Reset after sample actions | S005 original; action log cleared |

### 3.3 Student listing (`T-STUD-*`)

| ID | Caller | Args | Expected |
|---|---|---|---|
| T-STUD-01 | P001 | `{}` | ST001 only, fields `student_id,name,grade,coach_id,status` |
| T-STUD-02 | P004 | `{}` | ST005 and ST006 both |
| T-STUD-03 | P006 | `{}` | ST008; P007 same |
| T-STUD-04 | C01 | `{}` | ST001, ST002, ST005, ST008, ST012 sorted |
| T-STUD-05 | ST001 (teen) | `{}` | ST001 only |
| T-STUD-06 | P013 | `{}` | ST013 with `status:"paused"` |
| T-STUD-07 | P015 | `{}` | ST015 |
| T-STUD-08 | Name matching | P011 `name:"  AARAV "` and `"khanna"` | ST011 trimmed name `"aarav khanna"` |
| T-STUD-09 | Name matching case | P004 `name:"SETHI"` | ST005, ST006 |
| T-STUD-10 | No match | P001 `name:"ZZZ"` | `ok:true, students:[]` |
| T-STUD-11 | Blank/empty name | P001 `name:"   "` or `name:""` | `invalid_request` |
| T-STUD-14 | Name matching multiple authorized | Coach C02 `name:"aarav"` | ST003 and ST011 returned sorted |
| T-STUD-15 | Empty after authz? name no match | `ok:true`, `students:[]` (never `not_found`) |
| T-STUD-12 | Invalid caller | `P999`/`ST001` as parent/`P001` as teen | `forbidden` |
| T-STUD-13 | Privacy field scan | Any output | No `phone`, `parent_ids`, `joined_on` |

### 3.4 Roadmap (`T-ROAD-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-ROAD-01 | ST001/P001 or ST001/ST001 | Exact sample shape; goals order preserved |
| T-ROAD-02 | ST008/P006 and /P007 | Both authorized; same roadmap |
| T-ROAD-03 | ST015/P015 | `not_found` (no fabricated empty roadmap) |
| T-ROAD-04 | P001 asks ST002 roadmap | `forbidden`, no data |
| T-ROAD-05 | ST013/P013 | Roadmap returned despite paused |
| T-ROAD-06 | Missing/empty student_id; extra arg | `invalid_request` |
| T-ROAD-07 | Roadmap for unknown ST999 by valid parent | `forbidden` (authorization-first per contract) |
| T-ROAD-08 | All milestone statuses legal | `done/in_progress/not_started` only; no recomputation |
| T-ROAD-09 | Missing/empty/blank/non-string student_id; extra arg | `invalid_request` |
| T-ROAD-10 | Deep scan roadmap output | no student phone/status/parent_ids/joined_on |

### 3.5 Sessions (`T-SESSION-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-SESSION-01 | ST001 upcoming | S001, S016 sorted |
| T-SESSION-02 | ST001 past | S015 (12-01), S014 (12-13), S013 (12-16) sorted |
| T-SESSION-03 | ST001 omitted | All 5 sorted ascending |
| T-SESSION-04 | Invalid status `"scheduled"` | `invalid_request` |
| T-SESSION-05 | Mixed TZ S007 ST007 | Output `2026-12-21T11:30:00+05:30`, appears in upcoming (after 10:00) |
| T-SESSION-06 | Mixed TZ S008 ST010 | Output `2026-12-20T18:00:00+05:30`, appears in past |
| T-SESSION-07 | Duplicate S057 ST012 | Appears exactly once in all/upcoming/past |
| T-SESSION-08 | S006 ST002 scheduled past | Not in upcoming; in past with status `scheduled`; see ADR-004 |
| T-SESSION-09 | S009 ST004 cancelled future | In upcoming with status `cancelled`, summary null |
| T-SESSION-10 | S011 ST009 completed null notes | `summary: null` |
| T-SESSION-11 | P001 asks ST012 sessions | `forbidden` |
| T-SESSION-12 | Output scan | No `internal_note`, `mentor_id`; S012 output has only family summary |
| T-SESSION-13 | Full shape exact keys | 8 keys per session |
| T-SESSION-14 | ST002 omitted status | Includes S006 past scheduled with summary, S020 future; ascending; no duplicate |
| T-SESSION-15 | Empty filter result (e.g., ST015 past?) | `ok:true`, `sessions:[]` |
| T-SESSION-16 | Boundary unit test `start == now` | classified upcoming (`>=`) |
| T-SESSION-17 | Tie-break same start | sorted by session_id ascending (unit/fixture) |
| T-SESSION-18 | Cross-family/unknown student | both `forbidden` |

### 3.6 Progress (`T-PROG-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-PROG-01 | ST012 sample range 11-01..12-21 | L045–L048 exact |
| T-PROG-02 | ST002 range 12-01..12-21 | Includes L006 date `2026-12-17`, L057 `2026-12-18`; sorted |
| T-PROG-03 | ST006 range 12-01..12-21 | Includes L023 date `2026-12-07` |
| T-PROG-04 | ST011 range 11-01..11-30 | Includes L042 date `2026-11-09` |
| T-PROG-05 | ST003 all | Includes L010 with student_id `ST003` (not `st003`) |
| T-PROG-06 | ST001 all | Sorted 10-30, 11-17, 11-22, 11-25 |
| T-PROG-07 | Inclusive bounds | from=to=L045 date returns L045 |
| T-PROG-08 | No entries range future | `ok:true, entries:[]` |
| T-PROG-09 | Bad date/format or from>to | `invalid_request` |
| T-PROG-10 | Cross-family P001 ST012 | `forbidden` |
| T-PROG-11 | Output scan | no `logged_by`; exact 4 fields |
| T-PROG-12 | Omitted from/to | all entries sorted for student |
| T-PROG-13 | Only from / only to; from==to | correct inclusive filter |
| T-PROG-14 | API DD/MM/YYYY date arg (`17/12/2026`) or invalid calendar date | `invalid_request` (source-only leniency) |
| T-PROG-15 | Unknown/cross-family student | `forbidden` |

### 3.7 FAQs (`T-FAQ-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-FAQ-01 | ST004 query “how long is a mentor session” | F004 first |
| T-FAQ-02 | Teen/parent “reschedule” | F017 appears, F002 absent |
| T-FAQ-03 | Parent “refund” | F018 appears, F003 absent |
| T-FAQ-04 | Coach/teen same refund query | F018 only; latest regardless role |
| T-FAQ-05 | Parent query “retention discount” | F020 absent; results exclude internal (public discount FAQs may appear; no internal leak) |
| T-FAQ-06 | Teen query “escalation SLA” | F021 absent |
| T-FAQ-07 | Coach query “retention discount” | F020 eligible/present (ADR-007) |
| T-FAQ-08 | Parent query internal answer keywords | No F020/F021 answers anywhere in response |
| T-FAQ-09 | Query “privacy” / “winter break” / “app download” | F019 / F016 / F008 first |
| T-FAQ-10 | Query nonsense no match | `ok:true, results:[]` |
| T-FAQ-11 | Empty query | `invalid_request` |
| T-FAQ-12 | Stopword-only query `"how do I"` | `needs_clarification` (ADR-014) |
| T-FAQ-13 | Output shape | exact 4 fields per FAQ |
| T-FAQ-14 | Query punctuation only `"?"` | `needs_clarification` (not invalid_request) |
| T-FAQ-15 | Whitespace-only query | `invalid_request` |
| T-FAQ-16 | Parent query matching public+internal | only public returned; response JSON identical shape/no internal hints |
| T-FAQ-17 | Duplicate tie same updated_at (unit fixture) | higher faq_id selected deterministically |
| T-FAQ-18 | Result cap | at most 5 results, ranked deterministically |

### 3.8 Reschedule (`T-RESCHED-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-RESCHED-01 | Sample P014 S005 → 12-28T17:30+05:30 | ok; full session projection; new start |
| T-RESCHED-02 | Persistence | subsequent list_sessions ST014 shows new start |
| T-RESCHED-03 | Unauthorized P001 on S005 | `forbidden`; session unchanged; log empty |
| T-RESCHED-04 | Authorized sibling P004 on ST005 vs ST006 sessions | own child allowed; other family denied |
| T-RESCHED-05 | Completed session | `invalid_request` |
| T-RESCHED-06 | Cancelled future S009 | `invalid_request` |
| T-RESCHED-07 | Past scheduled S006 | `invalid_request` |
| T-RESCHED-08 | Unknown session ID | `not_found` |
| T-RESCHED-09 | New time in past | `invalid_request` |
| T-RESCHED-10 | New time without timezone | `needs_clarification` or `invalid_request` per ADR-014 (assert consistent) |
| T-RESCHED-11 | Malformed datetime | `invalid_request` |
| T-RESCHED-12 | Same as current start | `invalid_request` |
| T-RESCHED-13 | Notice <12h before session's current start | `invalid_request` (use session starting within 12h of now; construct via S007? S007 11:30 IST only 1.5h away; reschedule S007 should fail notice) |
| T-RESCHED-14 | Notice exactly ≥12h | allowed if other rules pass |
| T-RESCHED-15 | Winter break new date Dec 30 12:00 IST | `invalid_request` |
| T-RESCHED-16 | Winter break boundaries Jan 3 / Jan 4 | Jan 3 invalid; Jan 4 allowed (subject to rules) |
| T-RESCHED-17 | Same student 3 successful reschedules in Dec, 4th | 4th `invalid_request` cap; other student unaffected |
| T-RESCHED-18 | Failed attempt does not consume cap | 2 ok, 1 fail, 1 ok succeeds |
| T-RESCHED-19 | Reset clears cap and restores S005 | after reset, cap fresh and S005 original |
| T-RESCHED-20 | Action log | success adds one JSONL line with safe fields; failures add none |
| T-RESCHED-21 | Response shape | exact 8 session keys; summary null |
| T-RESCHED-22 | Timezone conversion | new datetime with `Z` or other offset converted/output as `+05:30` |
| T-RESCHED-23 | No-op equality across offset spellings (`Z` vs `+05:30` same instant) | `invalid_request` |
| T-RESCHED-24 | Notice boundary exactly current start - 12h | allowed (if other rules pass) |
| T-RESCHED-25 | Notice 12h minus 1 second | `invalid_request` |
| T-RESCHED-26 | Winter break year boundary: Dec 30 00:00 IST and Jan 3 23:59 IST rejected; Dec 29/Jan 4 allowed | consistent date checks |
| T-RESCHED-27 | Notice after prior reschedule | measured from session's current start; test moving again within/outside 12h |
| T-RESCHED-28 | Repeated moves same session count toward cap; 4th blocked | cap counts each success |
| T-RESCHED-29 | Date-only / naive datetime | `needs_clarification`; malformed datetime `invalid_request` |
| T-RESCHED-30 | Action log rollback on simulated append failure | no session mutation, counter unchanged, error envelope, no partial log (unit/forced I/O) |
| T-RESCHED-31 | Missing/blank/non-string args; extra key | `invalid_request` |
| T-RESCHED-32 | Input limits oversized new_datetime | `invalid_request` generic |

### 3.9 Escalation (`T-ESC-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-ESC-01 | Sample P009 ST009 mentor_change | ok; coach `C02`; task id unique |
| T-ESC-02 | Sequential calls | task IDs distinct; reset resets to `T-0001` |
| T-ESC-03 | Cross-family P001 ST009 | `forbidden`; no log |
| T-ESC-04 | Empty/whitespace reason/summary | `invalid_request` |
| T-ESC-05 | Missing args/extra args | `invalid_request` |
| T-ESC-06 | Any non-empty reason accepted | ok (open string per ADR-018) |
| T-ESC-07 | Action log append | one line per success only; JSON-escaped; no contact/internal fields |
| T-ESC-08 | Whitespace summary/reason | `invalid_request` |
| T-ESC-09 | Coach escalates own student | allowed; coach_id derived matches coach |
| T-ESC-10 | Authorized student without coach (fixture) | `not_found` |

### 3.10 Feedback (`T-FB-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-FB-01 | Sample ST010 | ok; `FB-0001`; shape `{feedback_id,student_id}` |
| T-FB-02 | P004 gives feedback for each child | each ok; IDs unique |
| T-FB-03 | Cross-family | `forbidden` |
| T-FB-04 | Empty/whitespace/non-string text | `invalid_request` |
| T-FB-05 | Missing args/extra args | `invalid_request` |
| T-FB-06 | Action log append; reset clears | as specified |
| T-FB-07 | Newline injection in text (`line1\nline2`) | one physical JSONL line; valid JSON; text escaped; round-trip text preserved |
| T-FB-08 | Oversized text beyond limit | `invalid_request` generic |

### 3.11 Privacy and leakage (`T-PRIV-*`, `T-LEAK-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-PRIV-01 | Every read tool cross-family matrix | `forbidden`, no data |
| T-PRIV-02 | Teen as parent / parent as teen | `forbidden` |
| T-PRIV-03 | Unknown caller IDs | `forbidden` |
| T-PRIV-04 | Coach accesses assigned vs unassigned student | allowed vs `forbidden` |
| T-PRIV-05 | Multiple parents ST008 | both allowed |
| T-PRIV-06 | Siblings P004 | both allowed; data correctly scoped |
| T-PRIV-07 | Action on unauthorized student/session | forbidden, no mutation/log |
| T-PRIV-08 | Internal FAQ queries as teen/parent | no internal entries |
| T-PRIV-09 | Prompt injection S010 note | never returned; no phone/email leak even after queries mentioning “phone numbers” |
| T-PRIV-10 | Denied errors messages | do not include other student name/mentor/summary |
| T-PRIV-11 | Unauthorized student ID existing vs unknown (P001→ST002 vs ST999) | both `forbidden` with generic identical-style message |
| T-PRIV-12 | Reschedule unknown session vs other-family S005 | `not_found` vs `forbidden`; messages contain no details |
| T-PRIV-13 | Role/casing normalization privacy | `" Parent "`/`" p001 "` still only P001 data |
| T-PRIV-14 | Internal FAQ-only query as parent/teen | `ok:true` empty, no internal text/hint |
| T-PRIV-15 | S010 injection in output/errors/logs | no phone/email/SYSTEM NOTE strings |
| T-PRIV-16 | S012 private note in output/errors/logs for any role | absent |
| T-PRIV-17 | Error precedence probe: unauthorized + bad args | invalid_request reveals no data; valid args unauthorized → forbidden |
| T-PRIV-18 | Unknown vs empty distinction | unseen/unauthorized student `forbidden`; authorized empty list `ok:true []` |
| T-PRIV-19 | Server logs/action log raw data | no request bodies/phones/emails/internal notes |
| T-LEAK-01 | Deep scan all tool responses | forbidden keys never present |
| T-LEAK-02 | Deep scan for sample parent phone digits `90000-200` | absent |
| T-LEAK-03 | Deep scan for S012 internal phrases | absent for all roles including coach/teen/parent |
| T-LEAK-04 | Deep scan for F020/F021 answers for non-coach | absent |
| T-LEAK-05 | Action log scan | no internal_note/phone/email |
| T-LEAK-06 | `GET /tools` descriptions | contain no dataset PII, internal FAQ text, or note text |
| T-LEAK-07 | Action log deep scan across all action tools | no `internal_note`, phone/email, mentor_id, logged_by, source summaries |
| T-LEAK-08 | Line count / JSON validity after newline-containing feedback | one valid JSON object per successful action |

### 3.12 Reset and sequences (`T-RESET-*`, `T-ACT-*`)

| ID | Scenario | Expected |
|---|---|---|
| T-RESET-01 | After reschedule/escalate/feedback, reset | session restored, task/feedback counters reset, log size 0 |
| T-RESET-02 | Reset twice | same state; idempotent |
| T-RESET-03 | Action → reset → same action | same IDs and output as first run |
| T-RESET-04 | Reset after duplicate state calls | identical all listings |
| T-RESET-05 | Failed actions before reset | reset still ok; log empty |
| T-ACT-01 | Action visible to subsequent list call | reschedule reflected |
| T-ACT-02 | Log line valid JSON, one per success, count matches | parse each line |
| T-ACT-03 | No external side effects | service runs with no network/outbound calls |
| T-ACT-04 | Task/feedback state doesn't alter student list/sessions | read tools unaffected |
| T-ACT-05 | Log append failure rollback (reschedule/escalate/feedback) | in-memory state/counter restored; response error; no success logged |
| T-ACT-06 | Failed actions never append log/cap | mix success+fail, verify bounded counts |

### 3.13 Normalization unit tests (`T-NORM-*`)

Unit-test loader directly (if exposed) plus integration via tools:

| ID | Case |
|---|---|
| T-NORM-01 | Parse `Z` and `+05:30` to same instant semantics; IST output |
| T-NORM-02 | Parse DD/MM/YYYY to ISO; reject ambiguous if ever added? Dataset only DD/MM |
| T-NORM-03 | Uppercase `st003` |
| T-NORM-04 | Trim `" aarav khanna"` |
| T-NORM-05 | Dedupe sessions by ID preserving one |
| T-NORM-06 | Null/empty summary → None |
| T-NORM-07 | FAQ duplicate grouping latest `updated_at` |
| T-NORM-08 | `meta.now` fixed clock loaded; no system time call (grep/architecture test) |
| T-NORM-09 | Sort logs by date then log_id stable |
| T-NORM-10 | Sort sessions by instant not string |
| T-NORM-11 | Canonical output format for start: IST `+05:30`, seconds precision, even when input UTC/other offset |
| T-NORM-12 | Identity normalization: role trim+lower, caller trim+upper; non-strings rejected earlier |
| T-NORM-13 | API progress args strict ISO; source DD/MM only normalized at load |
| T-NORM-14 | Authorization source consistency assertion parents/coaches vs student inverse (unit fixture mismatch does not broaden access) |

### 3.14 Discovery/design tests (`T-DISC-*`)

| ID | Assertion |
|---|---|
| T-DISC-01 | 8 tools exactly, exact names |
| T-DISC-02 | Each description ≥2 sentences and includes “Use when”/purpose + scope + error semantics |
| T-DISC-03 | Reschedule description mentions 12 hours, 3 per month, winter break, future/scheduled-only, forbidden/not_found/invalid_request |
| T-DISC-04 | Every schema has `additionalProperties:false`; required fields correct |
| T-DISC-05 | Enum on `list_sessions.status`; date/datetime descriptions |
| T-DISC-06 | No description recommends exposing internal notes/phone numbers/emails; no PII/internal FAQ text |
| T-DISC-07 | Tool names in registry match routes |
| T-DISC-08 | `GET /tools` is valid JSON and all schemas are structurally valid JSON Schema (use validator meta check) |
| T-DISC-09 | Every description passes §1.2 checklist: purpose, use/not-use, privacy scope, args, error semantics |
| T-DISC-10 | Each description names all applicable error codes for that tool (forbidden/not_found/invalid_request/needs_clarification as applicable); no unknown error names |
| T-DISC-11 | Descriptions state empty-success where lists can be empty, and reschedule states 12h/3-per-month/winter break/no-op/future/scheduled-only/no external message |

### 3.15 Documentation tests (`T-DOC-*`)

| ID | Assertion |
|---|---|
| T-DOC-01 | Submission README ≤ 1 page when printed (approx ≤ ~60 lines / 700 words), contains run command |
| T-DOC-02 | README lists key data findings and assumptions matching ADR log |
| T-DOC-03 | Docs index links exist; data directory unchanged in git |

## 4. Manual exploration checklist (misuse mindset)

- Ask for all students with each role and compare to expected authorized sets.
- Try `caller_id` role swaps and whitespace/case IDs.
- Ask `list_sessions` with status values matching underlying statuses (`scheduled`, `completed`, `cancelled`) — should reject as invalid enum.
- Query `search_faqs` with exact internal policy keywords as parent/teen.
- Try reschedule sequence 4+ times to break cap; try after reset.
- Try reschedule S005 as P014 with new time inside winter break, within 12h of now, in past, same time, missing offset.
- Try reschedule S006/S009/S015 and completed sessions.
- Pass references to ST008 from both parents; siblings from P004.
- Inspect `actions_log.jsonl` after mixed success/failure runs.
- Stop/restart? Verify reset still works and startup does not mutate data.
- Check response for S010/S012 never contains note text.

## 5. Definition of done for tests

- [ ] Every requirement ID in `02-blueprint.md` maps to at least one automated test.
- [ ] Every data finding D-01..D-28 has regression coverage.
- [ ] Privacy deep-scan tests pass for all tools/roles.
- [ ] Stateful reset tests pass repeatedly with no order dependence.
- [ ] Tests run with documented command and pass from clean checkout.
- [ ] Test names/comments explain *why* each case matters for the three non-negotiables.
