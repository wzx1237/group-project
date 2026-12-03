// Fixing a bad split by hand: which pages of an upload are covers, and the lists to send when a person
// merges two exams or starts a new one. The server cuts the upload again from the full list of cover pages.

const RESOLVED = ['matched', 'assigned']

export const coverPages = (upload) => upload.pages.filter((page) => page.is_cover).map((page) => page.page)

// The exam that starts at `startPage` stops being an exam of its own: its pages join the exam before it.
export const mergeWithPrevious = (covers, startPage) => covers.filter((page) => page !== startPage)

// `page` becomes the first page of an exam of its own.
export const startExamAt = (covers, page) => [...new Set([...covers, page])].sort((a, b) => a - b)

export function coversEvery(upload, size) {
  const kept = new Set(
    upload.submissions.flatMap((exam) => Array.from({ length: exam.end_page - exam.start_page + 1 }, (_, i) => exam.start_page + i)),
  )
  const covers = []
  let position = 0
  for (const { page } of upload.pages) {
    if (!kept.has(page)) {
      if (position) covers.push(page)
      position = 0
    } else {
      if (position % size === 0) covers.push(page)
      position += 1
    }
  }
  return covers
}

// [first, last, startsWithCover] of each exam a list of covers makes; pages before the first cover are an exam too.
export function examRanges(covers, totalPages) {
  const starts = [...covers].sort((a, b) => a - b)
  if (!starts.length || starts[0] !== 1) starts.unshift(1)
  return starts.map((first, i) => [first, (starts[i + 1] ?? totalPages + 1) - 1, covers.includes(first)])
}

const sameExam = (exam, [first, last, cover]) =>
  exam.start_page === first && exam.end_page === last && Boolean(exam.starts_with_cover) === cover

// The exams that would be replaced by cutting the upload with these covers (the rest keep their matches).
export function replacedExams(upload, covers) {
  const ranges = examRanges(covers, upload.pages.length)
  return upload.submissions.filter((exam) => !ranges.some((range) => sameExam(exam, range)))
}

export const resolvedExams = (exams) => exams.filter((exam) => RESOLVED.includes(exam.match?.state))

// What to ask before applying an edit, or null when nothing a person did is lost: matches and assignments of
// replaced exams are dropped, and the new exams are matched again.
export function confirmation(upload, covers) {
  const lost = resolvedExams(replacedExams(upload, covers)).length
  if (!lost) return null
  return `This replaces ${lost === 1 ? 'an exam' : `${lost} exams`} already matched or assigned to ${
    lost === 1 ? 'a student' : 'students'
  }. They will be matched again, and any assigned by hand will need assigning again. Continue?`
}
