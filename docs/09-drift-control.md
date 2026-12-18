# 09 — Drift-Control Register

Purpose: keep code, tests, `GET /tools` descriptions, and submission README aligned with the brief and data. Use this file in every code review and before submission.

## 1. Source-of-truth hierarchy

```text
ASSIGNMENT.md + data/*.json + sample_calls.json
        ↓ (derived contract; change requires ADR)
02-blueprint.md requirement IDs + 05-tool-contracts.md
        ↓ (implementation follows contract, not vice versa)
code (registry schemas/descriptions + handlers + central authz/policy/store)
        ↓ (must prove each rule)
tests mapped to requirement IDs
        ↓
submission README (one-page summary + assumptions)
```

Rule: if code and docs disagree, stop and decide which matches the brief/data, then update both in the same commit and record an ADR if behavior changes.

## 2. Invariant register (single enforcement points)

| Invariant | ID | Enforced in | Test proof |
|---|---|---|---|
| Caller identity resolved by role namespace | R-PRIV-01 | `src/authz.js resolveCaller` | T-PRIV-02/03 |
| Student access checked before data read | R-PRIV-01 | `src/authz.js requireStudentAccess` called by student tools | T-PRIV-01/04..06 |
| Allowlisted output only | R-PRIV-02/03 | `src/projections.js` | T-LEAK-01..06 |
| `internal_note` never leaves store | R-PRIV-03/05 | store private field + projector omission + no logging | T-LEAK-03, T-PRIV-09 |
| Internal FAQ coach-only | R-PRIV-04 | `src/search.js` audience filter | T-FAQ-05..08 |
| Fixed clock from meta | R-TRUTH-01 | `src/clock.js`; no system clock in src | T-NORM-08 |
| Date/TZ normalization | R-TRUTH-02/03 | `src/loader.js` | T-NORM-01..03, T-SESSION-05/06, T-PROG-02..05 |
| Session dedupe | R-TRUTH-03 | `src/loader.js` dedupe by session_id | T-SESSION-07 |
| Latest FAQ wins | R-TRUTH-05 | `src/loader.js`/`src/search.js` supersede grouping | T-FAQ-02..04, T-NORM-07 |
| No fabricated roadmap | R-TRUTH-04 | `src/tools/get_roadmap.js` not_found | T-ROAD-03 |
| Reschedule policy central | R-ACT-04 | `src/policy.js` (all checks one function) | T-RESCHED-01..22 |
| Atomic mutate + log on success only | R-ACT-02/03 | `src/store.js` lock + action log | T-RESET-01..05, T-ACT-01/02 |
| Reset restores pristine + clears log/counters | R-ACT-05 | `src/store.js resetAll` | T-RESET-01..05 |
| Unique deterministic IDs reset | R-TOOL-07/08 | counter in store | T-ESC-02, T-FB-01, T-RESET-03 |
| Tool descriptions usable by model | R-QUAL-03 | `src/registry.js` single source + description checklist | T-DISC-01..11 |
| Deterministic error precedence & input validation | R-API-08 | dispatcher/validation before tool execution | T-API-11..20 |
| Identity normalization/non-string rejection | R-API-08 | `src/authz.js` + envelope validator | T-API-11..16, T-NORM-12 |
| Privacy-safe errors/no student oracle | R-PRIV-06 | Generic error helpers; authz-before-existence for student tools | T-PRIV-10..19 |
| Action log redaction/escaping/rollback | R-PRIV-07, R-ACT-02 | `src/store.js` action transaction + log allowlist | T-ACT-05/06, T-LEAK-05/07/08, T-RESCHED-30 |
| Empty list success vs not_found/forbidden | R-TRUTH-06 | Tool handlers + contract rules | T-STUD-10/15, T-PROG-08, T-FAQ-10, T-ROAD-03 |
| Strict API dates vs lenient source normalization | R-TRUTH-02 | validation layer + loader | T-NORM-11..13, T-PROG-14, T-RESCHED-29 |
| Reschedule notice/cap/repeat semantics central | R-ACT-04 | `src/policy.js` single implementation | T-RESCHED-23..28 |

## 3. Change-impact matrix — what to update when changing X

| Change | Must update |
|---|---|
| Tool arg/schema/description | `02-blueprint` contract, `05-tool-contracts`, `registry.py` schema+description, validation tests, `07-test-plan`, description checklist `11-edge-case-exception-matrix` §1.2, ADR-029 |
| Error precedence/code mapping | `02-blueprint` §6, `11-edge-case-exception-matrix` §2, `04-data-and-access`, handlers/error helpers, T-API-11..20/T-PRIV-17/18, ADR-021/024 |
| Edge-case/exception behavior | `11-edge-case-exception-matrix` matrix, relevant contract section, regression test IDs, ADR if new ambiguity |
| Authorization rule | `04-data-and-access`, `authz.py`, `07-test-plan`, ADR if changed |
| Response field | `04-data-and-access` allowlist, `05-tool-contracts` shape+sample, `projections.py`, tests, ADR |
| Reschedule policy/rule | `policies.py`, `05-tool-contracts` description, `02-blueprint` requirement, tests, ADR |
| Dataset anomaly handling | `01-assignment-audit` new finding, `loader.py`/policy, `04-data-and-access` normalization, regression test, ADR if ambiguous |
| Reset/action log behavior | `03-architecture`, `06-procedures`, `store.py`, reset tests, README |
| Error code/message convention | `02-blueprint` §6, `05-tool-contracts` error tables, tests, ADR |
| Submission README claims | Verify against ADRs/tests; update docs first |

## 4. PR / commit checklist

- [ ] I did not edit anything under `data/` or `ASSIGNMENT.md`.
- [ ] No new tool added/removed; eight names unchanged; `GET /tools` matches registry.
- [ ] All new behavior has a requirement ID and test ID; all tests pass after `POST /reset`.
- [ ] `grep` checks: no `datetime.now`, `time.time`, `date.today`; no system clock use.
- [ ] `grep` checks: `internal_note` only in loader/store-internal/audit/tests — not in projections/logs/responses.
- [ ] `grep` checks: phone/email/parent_ids/logged_by/mentor_id never in response projection or action log.
- [ ] `grep` checks: no hardcoded alternative policy numbers (e.g., `24 hours`, `2 per month`, `F002`) in code/tests except regression asserting old FAQ suppressed.
- [ ] Error codes only the allowed four; error precedence tested; no raw values/private data in messages; unknown/unauthorized student-scoped IDs both `forbidden`.
- [ ] Empty collection returns `ok:true []`; missing authorized single object returns `not_found`; no invented success data.
- [ ] Every tool description passes `11-edge-case-exception-matrix.md` §1.2 (purpose, use/not-use, privacy, args, all applicable error codes).
- [ ] Action log: JSON-escaped one line per success, append+flush under lock, rollback on append failure, failed actions no log/cap; `/reset` creates/truncates file.
- [ ] ADRs updated for any assumption/decision change; docs and submission README consistent; new ADR numbering continues stable.
- [ ] `actions_log.jsonl` not tracked/committed; reset truncates it.

## 5. Drift tripwires

### 5.1 Forbidden code patterns

```bash
# System clock usage (must be empty outside tests/docs)
rg -n "Date\\.now|new Date\\(\\)|datetime\\.now|time\\.time" src/

# Policy constants outside central policy/doc (inspect hits)
rg -n "24 hours|24h|2 per month|12 hours|12h|3 per month|Dec 30|January 3" src/ tests/

# Sensitive field names in projections/routes (inspect hits)
rg -n "internal_note|phone|email|logged_by|parent_ids|mentor_id" src/

# Raw record spread/return risks (inspect hits)
rg -n "\.\.\.(record|session|student|entry|faq|raw)" src/

# Action log/direct request logging risks (inspect hits)
rg -n "internal_note|summary_for_family|phone|email|mentor_id|logged_by" src/ | rg -v "projections.js|loader.js|store.js"

# Error precedence and code strings (inspect every tool for ad-hoc codes/messages)
rg -n "forbidden|not_found|invalid_request|needs_clarification" src/
```

Trips are prompts for review, not automatically failures if hit is in loader/internal store/tests.

### 5.2 Contract drift checks (automated tests)

1. `GET /tools` names == expected 8; schemas match handler validation; required fields match `05-tool-contracts`.
2. Snapshot/sample-call test responses match required fields exactly.
3. Deep-string leak scan on all tool outputs.
4. Reset state snapshot equality before/after cycle.
5. `actions_log.jsonl` parse + schema check.

### 5.3 Documentation link check

All relative links in `docs/` resolve; requirement IDs referenced in tests exist in `02-blueprint.md`; ADR IDs referenced in other docs exist in `08-decisions.md`.

## 6. Review questions (spend 5 minutes)

1. Could a tricked model ask this tool for another student's roadmap/sessions/progress or phone/email? Where is the single guard?
2. Does any response or log serialize raw dicts or include `internal_note`?
3. Does any time decision use anything other than `meta.now`? What happens at exactly `now` (>= vs >)?
4. Which FAQ is authoritative for reschedule/refund? If the old one appears in search, what test catches it?
5. What does ST015 roadmap return? ST006 reschedule? S009? S057 count? L006 date? ST011 name filter?
6. If an action fails halfway, was state mutated or log written? Is lock held across check→mutate→log?
7. Does `/reset` restore everything including counters and log? Is reset tested twice in a row?
8. Would a model reading only `GET /tools` know when to use each tool and what each error means? Does description say 12h/3-per-month/winter break?
9. Does submission README fit one page and mention every assumption/decision honestly?
10. Did docs and code change together in this commit?

## 7. Glossary

| Term | Meaning |
|---|---|
| Caller | Authenticated identity `(caller_id, role)` supplied per tool request; normalized trim/case |
| Authorized student | Student caller may act for via self/parent/coach link |
| Internal note | `sessions.internal_note` — private staff note; never output/logged |
| Family summary | `sessions.summary_for_family` → response `summary` (null if empty/null) |
| Superseded FAQ | Older duplicate question entry replaced by latest `updated_at` (tie higher `faq_id`) |
| Action tool | `reschedule_session`, `escalate_to_coach`, `log_feedback` |
| Meta now | Fixed current datetime from `data/meta.json` |
| Allowlist projection | Explicit field-by-field construction of response dicts |
| Reset | `POST /reset` full restoration + log truncation |
| Error precedence | Fixed stage order determining first failure code (`11-edge-case-exception-matrix` §2) |
| Existence oracle | Using error-code differences to discover whether another family's record exists; mitigated by authz-first `forbidden` |
| Action transaction | Under lock: re-check → mutate → append+flush log; rollback on log failure |

## 8. Version history

| Date | Version | Change |
|---|---|---|
| 2026-12-17 | 1.0 | Initial audit + blueprint + architecture + procedures + tests + ADRs + drift control |
