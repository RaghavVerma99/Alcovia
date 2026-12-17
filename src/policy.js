import { invalidRequest } from './errors.js';
import { isOnOrAfter, isAfter, sameInstant, addHours, isWinterBreakIst, istYearMonth, formatIst } from './clock.js';

export const RESCHEDULE_NOTICE_HOURS = 12;
export const RESCHEDULE_MONTHLY_CAP = 3;

export function evaluateReschedule({ session, newStart, now, store, studentId }) {
  // session status must be scheduled
  if (session.status !== 'scheduled') {
    throw invalidRequest('Only scheduled sessions can be rescheduled.');
  }

  // original/current start must not be in the past
  if (session.start.getTime() < now.getTime()) {
    throw invalidRequest('This session is in the past and cannot be rescheduled. Please contact the coach for help.');
  }

  // new time must be in the future
  if (newStart.getTime() <= now.getTime()) {
    throw invalidRequest('The new session time must be in the future.');
  }

  // no-op (same instant)
  if (sameInstant(newStart, session.start)) {
    throw invalidRequest('The new time is the same as the current session time.');
  }

  // notice: now <= current_start - 12 hours
  const latestAllowedNoticeTime = addHours(session.start, -RESCHEDULE_NOTICE_HOURS);
  if (now.getTime() > latestAllowedNoticeTime.getTime()) {
    throw invalidRequest("Sessions need at least 12 hours' notice to reschedule.");
  }

  // monthly cap (calendar month of now in IST)
  const monthKey = istYearMonth(now);
  const used = store.getRescheduleCount(studentId, monthKey);
  if (used >= RESCHEDULE_MONTHLY_CAP) {
    throw invalidRequest('This student has reached the limit of 3 reschedules this month. Contact the coach for help.');
  }

  // winter break (IST dates of new time)
  if (isWinterBreakIst(newStart)) {
    throw invalidRequest('Sessions cannot be scheduled during the winter break (30 December–3 January).');
  }

  return {
    monthKey,
    canonicalStartIso: formatIst(newStart),
  };
}
