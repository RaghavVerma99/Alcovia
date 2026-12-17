import { requireStudentAccess } from '../authz.js';
import { notFound } from '../errors.js';
import { projectRoadmap } from '../projections.js';

export async function execute(store, caller, { student_id }) {
  const sid = requireStudentAccess(caller, student_id);
  const roadmap = store.getRoadmap(sid);
  if (!roadmap) {
    throw notFound('No roadmap is available for this student.');
  }
  return projectRoadmap(roadmap);
}
