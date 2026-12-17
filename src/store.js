import fs from 'node:fs';
import path from 'node:path';
import { loadData } from './loader.js';
import { parseMeta, formatIst } from './clock.js';

function deepCloneSession(session) {
  return {
    ...session,
    start: new Date(session.start.getTime()),
  };
}

function ensureFile(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (!fs.existsSync(filePath)) fs.writeFileSync(filePath, '');
}

export class Store {
  constructor({ dataDir, actionLogPath }) {
    this.dataDir = dataDir;
    this.actionLogPath = actionLogPath;
    this.meta = null;
    this.data = null;
    this.sessionsById = new Map();
    this.sessionsByStudentId = new Map();
    this.taskSeq = 0;
    this.feedbackSeq = 0;
    this.rescheduleCounts = new Map(); // key: `${student_id}:${YYYY-MM}`
    this._lock = Promise.resolve();
  }

  async init() {
    this.reloadFromDisk();
    ensureFile(this.actionLogPath);
  }

  reloadFromDisk() {
    this.meta = parseMeta(path.join(this.dataDir, 'meta.json'));
    this.data = loadData(this.dataDir);
    // Expose indexes for authz/tools
    this.studentsById = this.data.studentsById;
    this.parentsById = this.data.parentsById;
    this.coachesById = this.data.coachesById;
    this.roadmapsByStudentId = this.data.roadmapsByStudentId;
    this.resetMutableStateFromLoaded();
  }

  resetMutableStateFromLoaded() {
    this.sessionsById = new Map();
    this.sessionsByStudentId = new Map();
    for (const session of this.data.sessions) {
      const copy = deepCloneSession(session);
      this.sessionsById.set(copy.session_id, copy);
      const arr = this.sessionsByStudentId.get(copy.student_id) || [];
      arr.push(copy);
      this.sessionsByStudentId.set(copy.student_id, arr);
    }
    for (const [sid, arr] of this.sessionsByStudentId) {
      arr.sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
      this.sessionsByStudentId.set(sid, arr);
    }
    this.taskSeq = 0;
    this.feedbackSeq = 0;
    this.rescheduleCounts = new Map();
  }

  get now() {
    return new Date(this.meta.now.getTime());
  }

  get nowIso() {
    return this.meta.nowIso;
  }

  get timezone() {
    return this.meta.timezone;
  }

  // Serialize mutations to avoid interleaving.
  async withLock(fn) {
    const run = this._lock.then(() => fn());
    // Keep chain alive even on error.
    this._lock = run.then(() => undefined, () => undefined);
    return run;
  }

  resetAll() {
    return this.withLock(() => {
      this.reloadFromDisk();
      fs.writeFileSync(this.actionLogPath, '');
      return {
        reset: true,
        now: this.nowIso,
      };
    });
  }

  nextTaskId() {
    this.taskSeq += 1;
    return `T-${String(this.taskSeq).padStart(4, '0')}`;
  }

  nextFeedbackId() {
    this.feedbackSeq += 1;
    return `FB-${String(this.feedbackSeq).padStart(4, '0')}`;
  }

  getRescheduleCount(studentId, yearMonth) {
    return this.rescheduleCounts.get(`${studentId}:${yearMonth}`) || 0;
  }

  incrementRescheduleCount(studentId, yearMonth) {
    const key = `${studentId}:${yearMonth}`;
    this.rescheduleCounts.set(key, (this.rescheduleCounts.get(key) || 0) + 1);
  }

  decrementRescheduleCount(studentId, yearMonth) {
    const key = `${studentId}:${yearMonth}`;
    const next = (this.rescheduleCounts.get(key) || 0) - 1;
    if (next <= 0) this.rescheduleCounts.delete(key);
    else this.rescheduleCounts.set(key, next);
  }

  listSessionsForStudent(studentId) {
    const arr = this.sessionsByStudentId.get(studentId) || [];
    // Return copies? No need, but don't leak mutable refs outside; projectors copy fields.
    return arr.slice().sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
  }

  getSession(sessionId) {
    return this.sessionsById.get(sessionId) || null;
  }

  updateSessionStart(sessionId, newStartDate) {
    const session = this.sessionsById.get(sessionId);
    if (!session) return null;
    session.start = new Date(newStartDate.getTime());
    session.start_ist = formatIst(session.start);
    // Keep list sorted by start for the student.
    const arr = this.sessionsByStudentId.get(session.student_id) || [];
    arr.sort((a, b) => a.start.getTime() - b.start.getTime() || a.session_id.localeCompare(b.session_id));
    this.sessionsByStudentId.set(session.student_id, arr);
    return session;
  }

  getStudent(studentId) {
    return this.data.studentsById.get(studentId) || null;
  }

  getRoadmap(studentId) {
    return this.data.roadmapsByStudentId.get(studentId) || null;
  }

  getProgressLogs(studentId) {
    return (this.data.progressByStudentId.get(studentId) || []).slice();
  }

  listStudents() {
    return this.data.students.slice().sort((a, b) => a.student_id.localeCompare(b.student_id));
  }

  listFaqs() {
    return this.data.faqs.slice();
  }

  appendActionLog(record) {
    // Synchronous append+flush for atomicity with in-memory mutation.
    const line = JSON.stringify(record) + '\n';
    const fd = fs.openSync(this.actionLogPath, 'a');
    try {
      fs.writeFileSync(fd, line, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  logAction({ callerId, role, tool, args, result }) {
    const record = {
      logged_at: this.nowIso,
      caller_id: callerId,
      role,
      tool,
      args,
      result,
    };
    this.appendActionLog(record);
    return record;
  }
}
