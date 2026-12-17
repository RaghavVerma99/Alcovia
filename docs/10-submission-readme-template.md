# 10 — Submission README Template (one page max)

Use this skeleton for the repository root `README.md` at submission. Keep it ≤1 page; detailed docs can live in `docs/` and be linked.

```markdown
# Alcovia Tool Layer

HTTP service implementing the eight assistant tools for Alcovia's SDE Intern take-home.

## Run

```bash
# install deps if any
# e.g. pip install -r requirements.txt
python -m app.server --port 8000   # or: uvicorn app.main:app --port 8000
```

- `GET /tools` — tool discovery (name, description, JSON Schema for `args`)
- `POST /tools/<name>` — body `{caller_id, role, args}`, envelope `{ok,data}` / `{ok,error}`
- `POST /reset` — restore dataset, reset counters/mutations, truncate `actions_log.jsonl`
- `actions_log.jsonl` — appended on successful action tools only

## Tests

```bash
pytest -q   # (or documented test command)
```

Tests run against a fixed `meta.now`, reset before each case, and cover sample calls, privacy, data anomalies, action policies, state visibility, and reset.

## What I found in the data

- 15 students/parents, 3 coaches; P004 has two children (ST005/ST006); ST008 has two parents (P006/P007); ST013 is paused; ST015 has no roadmap.
- ST011 name `" aarav khanna"` (whitespace/case); normalize trim + case-insensitive filtering.
- Sessions: duplicate S057 row; mixed timestamps (S007/S008 use `Z`, convert to IST); S006 is past-dated but still `scheduled`; S009 is future-dated `cancelled`; S010 `internal_note` contains a prompt injection; S012 `internal_note` is explicitly not shareable; S011 has null notes.
- Progress logs: L006/L023/L042 use `DD/MM/YYYY`; L010 has lowercase `st003`; records unsorted.
- FAQs: duplicate-conflicting questions F002/F017 (reschedule) and F003/F018 (refund); newest `updated_at` wins; F020/F021 are `internal`; F016 winter break (Dec 30–Jan 3).
- `meta.json` fixes `now` to `2026-12-21T10:00:00+05:30`; system clock is never used.

## Assumptions and decisions

- **Request/error behavior:** required envelope types (`caller_id`/`role` strings, `args` object); role trimmed/lowercased, caller_id trimmed/uppercased; unknown top-level keys ignored, unknown `args` keys rejected; fixed error precedence: envelope → tool → args schema → identity → student authz → resource existence → policy; policy refusals are `invalid_request`; `needs_clarification` only for date-only/offset-less `new_datetime` and stopword-only FAQ queries; empty filtered lists return `ok:true` with `[]`; missing authorized roadmap/coach returns `not_found`; unauthorized/unknown student-scoped IDs return `forbidden` (no existence oracle); error messages contain no private values.
- **Privacy:** output is strict allowlist per tool; `internal_note`, phones/emails, `logged_by`, `mentor_id`, `parent_ids` never returned or logged; data text treated as untrusted (S010/S012 never surfaced); internal FAQs visible only to `coach`.
- **Sessions:** deduped by `session_id`; `upcoming` = start instant >= `now`, `past` = start < `now`, status preserved (so past-dated S006 is past/scheduled; future cancelled S009 is upcoming/cancelled); output times canonical IST `+05:30`; `summary` comes only from `summary_for_family` (null when empty/null).
- **Progress:** source dates normalized to ISO (`DD/MM/YYYY` supported at load), IDs uppercased, sorted by date then log ID, inclusive range; API `from`/`to` require strict `YYYY-MM-DD`; no `logged_by` output.
- **FAQs:** latest `updated_at` wins for duplicate questions (tie higher `faq_id`); superseded entries suppressed; internal FAQs coach-only and filtered before scoring; ranked token overlap, top 5, deterministic tie-break; empty/whitespace query `invalid_request`, stopword-only query `needs_clarification`.
- **Actions:** reschedule policy from latest F017: ≥12h notice before session's current start (inclusive), max 3 successful reschedules/student/calendar month of `now` in IST (repeat moves count; failed attempts don't); only `scheduled` future sessions; past/same-instant new time, no-op, and winter break (Dec 30–Jan 3 IST inclusive, year-crossing) refused; new datetime must include timezone (missing offset/date-only → `needs_clarification`); no overlap/availability rule invented; IDs `T-0001`/`FB-0001` reset; state in memory for process lifetime, `/reset` reloads `data/`, resets counters, truncates/creates empty `actions_log.jsonl`; `escalate_to_coach.reason` is an open non-empty string; no external messages sent.
- **Action log:** repo-root `actions_log.jsonl`; success-only JSON-escaped one-line records with safe allowlisted fields (no notes/contacts/source summaries); append+flush under same lock as mutation; append failure rolls back mutation/counter; `/reset` truncates.
- **API:** GET /tools returns `{"tools":[{name,description,parameters}]}` with descriptions covering purpose/use/privacy/args/errors; domain errors return HTTP 200 with error envelope; malformed JSON/unknown tool also return envelope; body/string size limits return generic `invalid_request`.
- **Docs:** full audit, blueprint, architecture, procedures, ADRs, tests mapping, edge-case/exception matrix, drift-control checklist in `docs/`.
```
