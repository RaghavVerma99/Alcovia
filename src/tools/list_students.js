import { projectStudent } from '../projections.js';

export function validateArgs(args) {
  // validated by dispatcher via validateListStudentsArgs, but keep local export not needed
  return args;
}

export async function execute(store, caller, { name }) {
  let students = store.listStudents().filter((s) => caller.authorizedStudentIds.has(s.student_id));

  if (name !== undefined) {
    const needle = name.trim().toLowerCase();
    students = students.filter((s) => String(s.name || '').trim().toLowerCase().includes(needle));
  }

  return {
    students: students.map(projectStudent),
  };
}
