# 06 — Procedures and Runbooks

This file is the repeatable operating manual: how to build, run, verify, change, reset, recover, and submit.

## 1. Local setup and run procedure

### 1.1 Prerequisites

- Python 3.11+ (or chosen runtime), JSON files present in `data/`.
- No database, network access, or LLM keys required.
- `actions_log.jsonl` writable at project root (gitignored).

### 1.2 Start (one documented command)

The submission README must document the exact command. Reference:

```bash
pip install -r requirements.txt
python -m app.server --port 8000
```

(If using FastAPI: `uvicorn app.main:app --host 127.0.0.1 --port 8000`; either way, one command after dependency install; if standard library only, literally one command without install.)

Runtime behavior on startup:

1. Read `data/meta.json` → `now`/timezone.
2. Load and normalize all datasets; assert files exist and parse.
3. Do not truncate `actions_log.jsonl` on normal startup; leave it appendable. `POST /reset` is the explicit operation that truncates/creates an empty log (ADR-012/015). For deterministic fresh testing, test harness calls `/reset`.
4. Start HTTP listener on port from `--port`/`PORT` env.

### 1.3 Smoke test

```bash
curl -s http://localhost:8000/tools | python -m json.tool
curl -s -X POST http://localhost:8000/reset -H 'content-type: application/json' -d '{}'
curl -s -X POST http://localhost:8000/tools/list_students \
  -H 'content-type: application/json' \
  -d '{"caller_id":"P001","role":"parent","args":{}}'
```

Expected: 8 tools listed; reset `ok:true`; list_students returns ST001 only with 5 fields.

## 2. Standard request-handling procedure (implementation contract)

Every `POST /tools/<name>` executes:

Fixed precedence (first failure wins; see `11-edge-case-exception-matrix.md` §2):

1. **Transport** — read JSON body within size limit; malformed JSON/non-object → error envelope `invalid_request`.
2. **Envelope** — require string `caller_id`, string `role`, object `args`; missing/wrong types → `invalid_request`; extra top-level keys ignored for forward compatibility; unknown `args` keys rejected later by schema.
3. **Route** — lookup tool registry; unknown tool → `invalid_request` (HTTP 404 optional with envelope).
4. **Argument validation** — validate `args` against JSON Schema (types, required, enum, additionalProperties false, strict date/datetime parsing). Only two `needs_clarification` cases: date-only/offset-less `new_datetime`; stopword/punctuation-only FAQ query. Never touches data.
5. **Identity** — normalize role (`trim+lower`) and caller_id (`trim+upper`); resolve from role namespace; unknown/mismatch/unknown role string → `forbidden`.
6. **Authorization** — for student-scoped tools, check `student_id` in caller.authorized_students; not in set (including unknown IDs) → `forbidden`. For `reschedule_session`, look up session: missing → `not_found`; exists → authorize its student → `forbidden` if not.
7. **Domain execution/policy** — read normalized store or run action policy; expected failures map to `not_found`/`invalid_request`; no mutation before all checks pass.
8. **Projection** — construct response dict via explicit allowlist; never return raw source dicts.
9. **Action logging** — under same lock: mutate + append one JSON-escaped JSONL line + flush before responding; on append failure roll back mutation/counter and return generic error; failed actions append nothing.
10. **Respond** — HTTP 200 with envelope for valid routes (success/domain error); generic boundary catch for unexpected exceptions; never leak stack traces/raw args/PII.

## 3. Reset procedure (test isolation)

When to run:

- Before every hidden or own test suite.
- Between stateful scenarios.
- After manual experimentation.

Steps (service handles `POST /reset`):

1. Acquire state lock.
2. Reload `data/*.json` from disk into pristine snapshot; rebuild indexes with all normalization rules (date formats, TZ, dedupe S057, FAQ supersede, trimmed names, uppercase IDs).
3. Reset mutable sessions copy, task/feedback counters (`T-0001`, `FB-0001`), reschedule month counters.
4. Truncate `actions_log.jsonl` to zero bytes (create if missing).
5. Release lock; return `{ok:true, data:{reset:true, now:<meta.now>}}`. Ignore request body; never write `data/`.

Verification after reset:

- `list_sessions(ST014)` S005 shows original `2026-12-29T16:30:00+05:30`.
- `actions_log.jsonl` size 0.
- Next task is `T-0001`, next feedback `FB-0001`.
- S005 reschedulable again (cap cleared).

Manual operator recovery if state is corrupted: call `POST /reset`; if disk log locked, stop service, delete `actions_log.jsonl`, restart, call reset. Never delete/modify files under `data/`.

## 4. Procedure: adding or changing a tool contract

Do not change the eight tools unless audit reveals a genuine blocker; hidden tests expect exact names/arguments. For any contract change (including schema detail):

1. Open `02-blueprint.md`; update/add requirement ID and API contract.
2. Update `05-tool-contracts.md` schema + model-facing description + error table.
3. Update `04-data-and-access.md` allowlist/authorization matrix if fields or scope change.
4. Update `registry.py` schema/description and handler validation together (single source or test `GET /tools` matches docs).
5. Add/adjust tests in `07-test-plan.md` and code; run full suite.
6. Record rationale in `08-decisions.md` (ADR) and update `09-drift-control.md` matrix if invariant changes.
7. Update submission README only if user-visible behavior/assumption changes.

Definition of done: docs, `GET /tools`, handler behavior, and tests all agree; no rule duplicated across handlers.

## 5. Procedure: handling a new data anomaly

1. Do not edit `data/`.
2. Add finding to `01-assignment-audit.md` with severity and record IDs.
3. Decide handling: normalize at load, refuse honestly, or policy check.
4. Record decision in `08-decisions.md`.
5. Implement in `loader.py`/`policies.py`/`authz.py` (one place), not in individual tools.
6. Add regression test in `07-test-plan.md` + test file.
7. Update `04-data-and-access.md` normalization table / data dictionary.

## 6. Procedure: action policy verification (reschedule)

Before accepting any reschedule, the policy module must evaluate, in order:

| Step | Check | Failure code |
|---|---|---|
| 1 | Args valid (`session_id` string; `new_datetime` explicit-offset ISO parses) | `invalid_request`; `needs_clarification` for date-only/offset-less |
| 2 | Caller valid (normalized role/caller) | `forbidden` |
| 3 | Session exists | `not_found` |
| 4 | Caller authorized for session's student | `forbidden` (generic) |
| 5 | Session status == `scheduled` (not completed/cancelled) | `invalid_request` |
| 6 | Session current start >= `now` (not past S006) | `invalid_request` |
| 7 | `new_datetime` instant > `now` | `invalid_request` |
| 8 | `new_datetime` instant != current start (offset-independent) | `invalid_request` |
| 9 | `now <= current_start - 12 hours` (F017 notice, inclusive) | `invalid_request` |
| 10 | Student successful reschedules in month of `now` < 3 (F017 cap; repeated same-session moves each count) | `invalid_request` |
| 11 | `new_datetime` IST calendar date outside Dec 30–Jan 3 inclusive (F016, year-crossing aware) | `invalid_request` |
| 12 | Under lock: mutate + increment + append+flush log; rollback on log failure | generic error on I/O failure |

Counts reset on `POST /reset`. Month key = year-month of `now` in Asia/Kolkata (`2026-12`). Failed attempts never consume cap. No overlap/availability check (ADR-009). Canonical output timestamp in IST `+05:30`, seconds precision.

## 7. Action log procedure

- Path: `<project root>/actions_log.jsonl`; directory exists/created; file gitignored.
- Format: one compact JSON object per line, UTF-8, newline-terminated; serialize with `json.dumps(..., ensure_ascii=False)` so user text cannot inject extra lines; flush under state lock before response.
- Append only on successful `reschedule_session`, `escalate_to_coach`, `log_feedback`; failed attempts append nothing.
- Fields: `logged_at` (meta now ISO), normalized `caller_id`, `role`, `tool`, validated `args` (user-provided `summary`/`text` allowed as call record), minimal `result` identifiers. Per-tool allowlist in `04-data-and-access.md` §2.9.
- Never include: `internal_note`, any phone/email, `mentor_id`, `logged_by`, full student/parent/coach/session records, or `summary_for_family` copies.
- If append fails: roll back in-memory mutation/counter, return generic error, do not report success.
- Reset truncates file to zero bytes (creates if absent); normal startup does not clear prior log (ADR-015).
- Test: failed action line count unchanged; success increments exactly one valid JSON line; deep scan log for forbidden keys/values.

## 8. Incident response runbooks

### 8.1 Suspected privacy leak

1. Stop service or roll back deployment/commit.
2. Identify leaking field/tool via logs/tests; confirm whether `internal_note`, phone/email, or unauthorized student data appeared.
3. Add failing privacy test reproducing leak (search response JSON/deep strings for forbidden values/tokens).
4. Fix projection/authz at the single central point; never just patch a single tool.
5. Re-run full suite; add ADR entry if contract changed.
6. Note incident + fix in README only if user-visible assumption changes.

### 8.2 Wrong action allowed (e.g., rescheduling completed/past session or over cap)

1. Reproduce with sequence test after `/reset`.
2. Verify policy order and state counters; ensure mutation did not occur before all checks.
3. Add regression test asserting no `ok:true`, no state change via `list_sessions`, no new action log line.
4. Fix `policies.py`; run stateful tests.

### 8.3 Dataset parse failure at startup

1. Inspect error message naming file/record (no PII dump).
2. Verify original data unchanged (`git diff -- data/`).
3. Add parser tolerance only for documented messy formats; do not silently drop records except exact duplicate session ID S057.
4. Add audit/regression test with the record.

### 8.4 State not resetting

1. Confirm `POST /reset` returns ok and reloads from disk (not stale copy).
2. Check all mutable structures reset: sessions, task/feedback counters, reschedule counters, action log file.
3. Add reset idempotence test running an action → reset → same action → identical normalized output.

## 9. Testing procedure

1. Start service on ephemeral/test port or use in-process test client.
2. Call `POST /reset` in fixture before each test (and after for stateful isolation).
3. Run test layers in order: contract/sample calls → normalization → authz/privacy → read tools → action policies → state/reset → `GET /tools` design lint.
4. Deep-scan every response JSON recursively for forbidden keys/values (`internal_note`, `phone`, `email`, S010 injection phrase, S012 note text, F020/F021 answers for non-coach).
5. Run the full audit-derived scenario list in `07-test-plan.md`.
6. Capture test command in README (`pytest -q` or equivalent).

## 10. Submission procedure

Before sending repo link:

1. `git status` clean; `data/` untouched except no changes; `actions_log.jsonl` not committed (gitignore) or empty.
2. Run full tests from clean checkout; all pass; deterministic.
3. Verify `GET /tools` returns 8 tools with descriptions and schemas; visually proofread descriptions as if you are a model deciding tool calls.
4. Start command from README works on fresh terminal/port.
5. Submission README ≤1 page contains:
   - one-command run instructions + port;
   - data findings (S006/S007/S008/S009/S010/S012/S057, ST011/ST013/ST015, L006/L010/L023/L042, F002/F017, F003/F018, F020/F021, P004/P006/P007);
   - assumptions/decisions (reschedule rules F017 + notice/cap basis/winter break F016, upcoming/past time cutoff preserving status, FAQs latest wins + internal coach-only, no roadmap `not_found`, error precedence/code choices/`needs_clarification` triggers, role/caller normalization, empty-vs-error rules, GET /tools shape, reset/action log semantics + redaction/rollback, no availability conflict rule);
   - how to run tests;
   - brief endpoint overview.
6. Push to personal GitHub repo; do not PR against assignment repo; send link in reply to assignment email.
7. Deadline: Saturday 19 December 2026, 12:00 IST — leave buffer for final clean test.

## 11. Documentation maintenance procedure

- Update docs in same commit as behavior change.
- Review `09-drift-control.md` checklist before merging/pushing.
- Keep ADR IDs stable; never renumber; supersede with new ADR.
- Keep this docs set and final README consistent; if final README must stay one page, docs carry detail and README links to docs? Submission README may link to docs folder; one page limit likely counts README body, links fine.
