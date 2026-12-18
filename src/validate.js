import { invalidRequest, needsClarification } from './errors.js';
import { parseIsoDate, parseIsoDateTime } from './clock.js';
import { hasMeaningfulQuery } from './search.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function parseJsonBody(rawBody) {
  if (rawBody === undefined || rawBody === null || rawBody === '') {
    throw invalidRequest('Request body must be a JSON object.');
  }
  if (typeof rawBody === 'object') {
    if (!isPlainObject(rawBody)) throw invalidRequest('Request body must be a JSON object.');
    return rawBody;
  }
  if (typeof rawBody !== 'string') {
    throw invalidRequest('Request body must be a JSON object.');
  }
  try {
    const parsed = JSON.parse(rawBody);
    if (!isPlainObject(parsed)) throw invalidRequest('Request body must be a JSON object.');
    return parsed;
  } catch (e) {
    if (e && e.code === 'invalid_request') throw e;
    throw invalidRequest('Request body must be valid JSON.');
  }
}

export function validateEnvelope(body) {
  if (!isPlainObject(body)) {
    throw invalidRequest('Request body must be a JSON object.');
  }
  const { caller_id, role, args } = body;
  if (typeof caller_id !== 'string') {
    throw invalidRequest('caller_id is required and must be a string.');
  }
  if (caller_id.trim() === '') {
    throw invalidRequest('caller_id must not be empty.');
  }
  if (typeof role !== 'string') {
    throw invalidRequest('role is required and must be a string.');
  }
  if (role.trim() === '') {
    throw invalidRequest('role must not be empty.');
  }
  if (!isPlainObject(args)) {
    throw invalidRequest('args is required and must be an object.');
  }
  // Unknown top-level keys are ignored.
  return { caller_id, role, args };
}

export function assertNoExtraArgs(args, allowedKeys) {
  const allowed = new Set(allowedKeys);
  for (const key of Object.keys(args)) {
    if (!allowed.has(key)) {
      throw invalidRequest(`Unknown argument: ${key}`);
    }
  }
}

const MAX_LENGTHS = {
  name: 120,
  student_id: 32,
  session_id: 32,
  status: 32,
  query: 500,
  new_datetime: 64,
  reason: 120,
  summary: 2000,
  text: 2000,
};

function enforceMaxLength(name, value) {
  const max = MAX_LENGTHS[name];
  if (max && value.length > max) {
    throw invalidRequest(`${name} is too long.`);
  }
  return value;
}

export function requireStringArg(args, name, { allowEmpty = false, trim = true } = {}) {
  const value = args[name];
  if (typeof value !== 'string') {
    throw invalidRequest(`${name} is required and must be a string.`);
  }
  const out = trim ? value.trim() : value;
  if (!allowEmpty && out === '') {
    throw invalidRequest(`${name} must not be empty.`);
  }
  return enforceMaxLength(name, out);
}

export function optionalStringArg(args, name, { trim = true } = {}) {
  if (!(name in args) || args[name] === undefined) return undefined;
  const value = args[name];
  if (typeof value !== 'string') {
    throw invalidRequest(`${name} must be a string.`);
  }
  const out = trim ? value.trim() : value;
  return enforceMaxLength(name, out);
}

export function validateListStudentsArgs(args) {
  assertNoExtraArgs(args, ['name']);
  const name = optionalStringArg(args, 'name');
  if (name !== undefined && name === '') {
    throw invalidRequest('name must not be empty.');
  }
  return { name };
}

export function validateStudentIdArgs(args) {
  assertNoExtraArgs(args, ['student_id']);
  const student_id = requireStringArg(args, 'student_id').toUpperCase();
  return { student_id };
}

export function validateListSessionsArgs(args) {
  assertNoExtraArgs(args, ['student_id', 'status']);
  const student_id = requireStringArg(args, 'student_id').toUpperCase();
  let status;
  if ('status' in args && args.status !== undefined) {
    if (typeof args.status !== 'string') {
      throw invalidRequest('status must be a string.');
    }
    status = args.status.trim();
    if (!['upcoming', 'past'].includes(status)) {
      throw invalidRequest('status must be one of: upcoming, past.');
    }
  }
  return { student_id, status };
}

export function validateGetProgressArgs(args) {
  assertNoExtraArgs(args, ['student_id', 'from', 'to']);
  const student_id = requireStringArg(args, 'student_id').toUpperCase();
  const from = parseOptionalStrictDateArg(args, 'from');
  const to = parseOptionalStrictDateArg(args, 'to');
  if (from && to && from > to) {
    throw invalidRequest('from must be on or before to.');
  }
  return { student_id, from, to };
}

function parseOptionalStrictDateArg(args, name) {
  if (!(name in args) || args[name] === undefined) return undefined;
  if (typeof args[name] !== 'string') {
    throw invalidRequest(`${name} must be a string in YYYY-MM-DD format.`);
  }
  const raw = args[name].trim();
  if (!raw) throw invalidRequest(`${name} must be a string in YYYY-MM-DD format.`);
  // Strict ISO only (source may be DD/MM but API must not accept it)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    throw invalidRequest(`${name} must be a YYYY-MM-DD date.`);
  }
  try {
    return parseIsoDate(raw, name);
  } catch {
    throw invalidRequest(`${name} must be a valid YYYY-MM-DD date.`);
  }
}

export function validateSearchFaqsArgs(args) {
  assertNoExtraArgs(args, ['query']);
  if (!('query' in args) || typeof args.query !== 'string') {
    throw invalidRequest('query is required and must be a string.');
  }
  const query = args.query.trim();
  if (query === '') {
    throw invalidRequest('query must not be empty.');
  }
  if (query.length > 500) {
    throw invalidRequest('query is too long.');
  }
  if (!hasMeaningfulQuery(query)) {
    throw needsClarification('What topic would you like help with? Please include a specific keyword or question.');
  }
  return { query };
}

export function validateRescheduleArgs(args) {
  assertNoExtraArgs(args, ['session_id', 'new_datetime']);
  const session_id = requireStringArg(args, 'session_id').toUpperCase();
  if (!('new_datetime' in args) || typeof args.new_datetime !== 'string') {
    throw invalidRequest('new_datetime is required and must be a string.');
  }
  const raw = args.new_datetime.trim();
  if (!raw) {
    throw invalidRequest('new_datetime must not be empty.');
  }
  if (raw.length > 64) {
    throw invalidRequest('new_datetime is too long.');
  }
  const newDatetime = parseNewDatetimeArg(raw);
  return { session_id, newDatetime, newDatetimeRaw: raw };
}

function parseNewDatetimeArg(raw) {
  // Fractional seconds are not accepted (canonical format is second precision).
  if (/\.\d+/.test(raw)) {
    throw invalidRequest('new_datetime must be a valid ISO 8601 datetime with timezone offset (second precision).');
  }
  // Date-only or offset-less local datetime => needs_clarification (only when parseable)
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    try { parseIsoDate(raw, 'new_datetime'); } catch {
      throw invalidRequest('new_datetime must be a valid ISO 8601 datetime with timezone offset.');
    }
    throw needsClarification('Please provide the new date, time, and timezone for the session.');
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    try { parseIsoDateTime(raw + '+00:00', 'new_datetime'); } catch {
      throw invalidRequest('new_datetime must be a valid ISO 8601 datetime with timezone offset.');
    }
    throw needsClarification('Please provide the timezone for the new session time (for example +05:30 or Z).');
  }
  // Must be ISO datetime with explicit offset/Z
  try {
    return parseIsoDateTime(raw, 'new_datetime');
  } catch {
    throw invalidRequest('new_datetime must be a valid ISO 8601 datetime with timezone offset.');
  }
}

export function validateEscalateArgs(args) {
  assertNoExtraArgs(args, ['student_id', 'reason', 'summary']);
  const student_id = requireStringArg(args, 'student_id').toUpperCase();
  const reason = requireStringArg(args, 'reason');
  const summary = requireStringArg(args, 'summary');
  return { student_id, reason, summary };
}

export function validateLogFeedbackArgs(args) {
  assertNoExtraArgs(args, ['student_id', 'text']);
  const student_id = requireStringArg(args, 'student_id').toUpperCase();
  const text = requireStringArg(args, 'text');
  return { student_id, text };
}

export function validateRole(role) {
  if (typeof role !== 'string') throw invalidRequest('role is required and must be a string.');
  const r = role.trim().toLowerCase();
  if (!r) throw invalidRequest('role is required.');
  // Unknown role string is a forbidden identity issue per docs? precedence says identity after schema.
  // We'll let authz handle unknown role; but schema/identity boundary: role must be one of known values.
  return r;
}

export function validateCallerId(callerId) {
  if (typeof callerId !== 'string') throw invalidRequest('caller_id is required and must be a string.');
  const c = callerId.trim();
  if (!c) throw invalidRequest('caller_id must not be empty.');
  return c;
}
