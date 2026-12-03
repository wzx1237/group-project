// canonical routing helpers for gradeflow application navigation
import { isStudentBased } from './gradingQueue'

// normalizes course object or string into a url safe route identifier
export function courseIdSlug(course) {
  if (!course) return ''
  if (typeof course === 'string') return course
  if (course.id) return course.id
  const code = course.code || 'course'
  const term = course.term || 'term'
  return `${code}-${term}`.toLowerCase().replace(/\s+/g, '-')
}

// builds url path to the main dashboard for a given course
export function coursePath(course) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}`
}

// builds url path to the staff roster view for a course
export function courseStaffPath(course) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/staff`
}

// builds url path to the student roster view for a course
export function courseRosterPath(course) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/roster`
}

// builds url path to the 4-step exam setup wizard for a course
export function examSetupPath(course) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/new`
}

// builds url path to the submissions upload screen for an exam
export function examUploadPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/upload`
}

// builds url path to the question and answer region definition page
export function examQuestionsPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/questions`
}

// builds url path to the rubric setup and editor page
export function examRubricPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/rubric`
}

// The grading entry point first asks for a question, then a student.
export function examGradePath(course, examId, kind) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/grading-queue${isStudentBased(kind) ? '/students' : ''}`
}

export function questionStudentsPath(course, examId, qid) {
  return `${examGradePath(course, examId)}/${encodeURIComponent(qid)}/students`
}

export function answerGradePath(course, examId, qid, studentUid) {
  return `/courses/${courseIdSlug(course)}/exams/${examId}/grade?${new URLSearchParams({ ...(qid && { q: qid }), student: studentUid })}`
}

// builds url path to the exam mistake analytics dashboard
export function examAnalyticsPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/analytics`
}

// builds url path to the exam feedback reports and grade release page
export function examReportsPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/reports`
}

// builds url path to the append-only change log and audit trail page
export function examAuditLogPath(course, examId) {
  const slug = courseIdSlug(course)
  return `/courses/${slug}/exams/${examId}/audit_log`
}

// builds url path to the assignment edit wizard, remembering `from` (the page it was opened on) to return to after saving
export function examEditPath(course, examId, from) {
  const slug = courseIdSlug(course)
  const path = `/courses/${slug}/exams/${examId}/edit`
  return from ? `${path}?${new URLSearchParams({ from })}` : path
}

// the page to go back to: `from` when it is a path inside the app, otherwise `fallback`.
// A full URL or a protocol-relative one ("//evil.example") is never followed.
export function returnPath(from, fallback) {
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.startsWith('/\\') ? from : fallback
}
