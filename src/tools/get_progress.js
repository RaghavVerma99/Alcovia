import { requireStudentAccess } from '../authz.js';
import { projectProgressEntry } from '../projections.js';

export async function execute(store, caller, { student_id, from, to }) {
  const sid = requireStudentAccess(caller, student_id);

  let entries = store.getProgressLogs(sid);
  if (from) entries = entries.filter((e) => e.date >= from);
  if (to) entries = entries.filter((e) => e.date <= to);

  return {
    entries: entries.map(projectProgressEntry),
  };
}
