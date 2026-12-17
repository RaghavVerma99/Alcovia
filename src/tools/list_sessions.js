import { requireStudentAccess } from '../authz.js';
import { projectSession } from '../projections.js';

export async function execute(store, caller, { student_id, status }) {
  const sid = requireStudentAccess(caller, student_id);
  const now = store.now;

  let sessions = store.listSessionsForStudent(sid);
  if (status === 'upcoming') {
    sessions = sessions.filter((s) => s.start.getTime() >= now.getTime());
  } else if (status === 'past') {
    sessions = sessions.filter((s) => s.start.getTime() < now.getTime());
  }

  return {
    sessions: sessions.map(projectSession),
  };
}
