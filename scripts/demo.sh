#!/usr/bin/env bash
set -euo pipefail
BASE="${BASE:-http://localhost:8000}"

echo "== health =="
curl -s "$BASE/health"; echo

echo "== tools =="
curl -s "$BASE/tools" | python3 -c "import sys,json; d=json.load(sys.stdin); print(len(d['tools']), 'tools')"

echo "== list students (P004 siblings) =="
curl -s "$BASE/tools/list_students" -H 'content-type: application/json' \
  -d '{"caller_id":"P004","role":"parent","args":{}}'; echo

echo "== forbidden cross-family =="
curl -s "$BASE/tools/get_roadmap" -H 'content-type: application/json' \
  -d '{"caller_id":"P001","role":"parent","args":{"student_id":"ST002"}}'; echo

echo "== reschedule success =="
curl -s "$BASE/tools/reschedule_session" -H 'content-type: application/json' \
  -d '{"caller_id":"P014","role":"parent","args":{"session_id":"S005","new_datetime":"2026-12-28T17:30:00+05:30"}}'; echo

echo "== reset =="
curl -s -X POST "$BASE/reset"; echo
