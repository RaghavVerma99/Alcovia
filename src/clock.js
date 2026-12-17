import fs from 'node:fs';

const IST_OFFSET_MINUTES = 330;
const IST_OFFSET = '+05:30';

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function parseMeta(metaPath) {
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const now = parseIsoDateTime(meta.now, 'meta.now');
  if (meta.timezone !== 'Asia/Kolkata') {
    // Still trust meta.now; timezone is informational in this dataset.
  }
  return {
    now,
    nowIso: meta.now,
    timezone: meta.timezone || 'Asia/Kolkata',
    raw: meta,
  };
}

export function parseIsoDateTime(value, fieldName = 'datetime') {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid ${fieldName}`);
  }
  const s = value.trim();
  // Require explicit timezone offset or Z.
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.(\d{1,3}))?(Z|([+-])(\d{2}):(\d{2}))$/);
  if (!m) throw new Error(`Invalid ${fieldName}`);
  const [, y, mo, d, h, mi, sec = '0', ms = '0', tz, sign, oh, om] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(sec);
  const milli = Number(ms.padEnd(3, '0'));
  assertValidDateParts(year, month, day, fieldName);
  assertValidTimeParts(hour, minute, second, milli, fieldName);

  let offsetMinutes = 0;
  if (tz === 'Z') {
    offsetMinutes = 0;
  } else {
    const offH = Number(oh);
    const offM = Number(om);
    if (offH > 23 || offM > 59) throw new Error(`Invalid ${fieldName}`);
    offsetMinutes = (sign === '-' ? -1 : 1) * (offH * 60 + offM);
  }
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second, milli) - offsetMinutes * 60_000;
  const dt = new Date(utcMs);
  if (Number.isNaN(dt.getTime())) throw new Error(`Invalid ${fieldName}`);
  // Round-trip guard for impossible dates like 2026-02-30
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second, milli));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day ||
      check.getUTCHours() !== hour || check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second) {
    throw new Error(`Invalid ${fieldName}`);
  }
  return dt;
}

export function parseIsoDate(value, fieldName = 'date') {
  if (typeof value !== 'string') throw new Error(`Invalid ${fieldName}`);
  const s = value.trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`Invalid ${fieldName}`);
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  assertValidDateParts(year, month, day, fieldName);
  return `${yPad(year)}-${pad2(month)}-${pad2(day)}`;
}

function yPad(y) { return String(y).padStart(4, '0'); }

function assertValidDateParts(year, month, day, fieldName) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) throw new Error(`Invalid ${fieldName}`);
  if (month < 1 || month > 12 || day < 1 || day > 31) throw new Error(`Invalid ${fieldName}`);
  const days = daysInMonth(year, month);
  if (day > days) throw new Error(`Invalid ${fieldName}`);
}

function assertValidTimeParts(hour, minute, second, milli, fieldName) {
  for (const n of [hour, minute, second, milli]) {
    if (!Number.isInteger(n)) throw new Error(`Invalid ${fieldName}`);
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59 || milli < 0 || milli > 999) {
    throw new Error(`Invalid ${fieldName}`);
  }
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatIst(date) {
  const ms = date.getTime() + IST_OFFSET_MINUTES * 60_000;
  const d = new Date(ms);
  const year = d.getUTCFullYear();
  const month = pad2(d.getUTCMonth() + 1);
  const day = pad2(d.getUTCDate());
  const hour = pad2(d.getUTCHours());
  const minute = pad2(d.getUTCMinutes());
  const second = pad2(d.getUTCSeconds());
  return `${year}-${month}-${day}T${hour}:${minute}:${second}${IST_OFFSET}`;
}

export function formatIstDate(date) {
  return formatIst(date).slice(0, 10);
}

export function isWinterBreakIst(date) {
  // Winter break: Dec 30 through Jan 3 inclusive (IST calendar date).
  const isoDate = formatIstDate(date);
  const mmdd = isoDate.slice(5); // MM-DD
  // Dec 30, Dec 31, Jan 01, Jan 02, Jan 03
  return mmdd === '12-30' || mmdd === '12-31' || mmdd === '01-01' || mmdd === '01-02' || mmdd === '01-03';
}

export function istYearMonth(date) {
  const d = formatIstDate(date);
  return d.slice(0, 7); // YYYY-MM
}

export function compareInstants(a, b) {
  return a.getTime() - b.getTime();
}

export function sameInstant(a, b) {
  return a.getTime() === b.getTime();
}

export function isAfter(a, b) {
  return a.getTime() > b.getTime();
}

export function isBefore(a, b) {
  return a.getTime() < b.getTime();
}

export function isOnOrAfter(a, b) {
  return a.getTime() >= b.getTime();
}

export function addHours(date, hours) {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

export function nowFromMeta(metaClock) {
  return new Date(metaClock.now.getTime());
}

export function parseFlexibleDateToIso(value, fieldName = 'date') {
  if (typeof value !== 'string') throw new Error(`Invalid ${fieldName}`);
  const s = value.trim();
  // ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return parseIsoDate(s, fieldName);
  // DD/MM/YYYY (source anomaly)
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (m) {
    const dd = Number(m[1]);
    const mm = Number(m[2]);
    const yyyy = Number(m[3]);
    assertValidDateParts(yyyy, mm, dd, fieldName);
    return `${yPad(yyyy)}-${pad2(mm)}-${pad2(dd)}`;
  }
  throw new Error(`Invalid ${fieldName}`);
}
