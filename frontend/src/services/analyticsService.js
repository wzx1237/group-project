// Worked out here from the rubric and grades in the database, until the backend has an analytics endpoint.
// Class results only count fully graded submissions, as the proposal says.

import { getAssignmentRoster } from '@/exam-distribution/lib/api'
import {
  allCriteria,
  appliedCriteria,
  formatNumber,
  gradingProgress,
  partLabel,
  partsOf,
  questionScore,
  rubricPoints,
  topLevel,
} from '@/lib/rubric'
import { fetchExamDecisions } from './gradingDecisionService'
import { fetchExamRubric } from './rubricService'

const BUCKET_SIZES = [2, 5, 10, 20]
const round1 = (n) => Math.round(n * 10) / 10
const isMultiple = (n, step) => Math.abs(n / step - Math.round(n / step)) < 1e-9

function median(sorted) {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : round1((sorted[mid - 1] + sorted[mid]) / 2)
}

// From the lowest score's bucket up to the top score, with at most about 20 buckets.
// A label ends at the highest score its bucket can hold, so "6–7.5" once half points are used.
function distribution(scores, totalPoints) {
  const size = BUCKET_SIZES.find((s) => totalPoints / s <= 20) ?? 50
  const buckets = []
  if (!scores.length) return { size, buckets }
  const step = [1, 0.5, 0.25, 0.1].find((g) => scores.every((s) => isMultiple(s, g))) ?? 0.01
  const last = Math.max(totalPoints, ...scores)
  for (let start = Math.floor(scores[0] / size) * size; start <= last; start += size) {
    const end = Math.min(Math.round((start + size - step) * 100) / 100, last)
    const range = start < 0 ? `${formatNumber(start)} to ${formatNumber(end)}` : `${start}–${end}`
    buckets.push({
      label: end > start ? range : formatNumber(start),
      count: scores.filter((s) => s >= start && s < start + size).length,
    })
  }
  return { size, buckets }
}

// For each graded question (each subquestion, for questions that have them): how many students were graded on it and
// how many got full credit. Unlike the class results, this counts a question as soon as it's graded.
function questionPerformance(questions, studentDecisions) {
  return topLevel(questions).flatMap((question, i) => {
    const label = `Q${i + 1}`
    const parts = partsOf(questions, question.qid)
    const gradable = parts.length ? parts.map((part, j) => [part, partLabel(label, j)]) : [[question, label]]
    return gradable.map(([q, name]) => {
      const graded = studentDecisions.map((d) => d[q.qid]).filter((decision) => appliedCriteria(q, decision).length)
      const correct = graded.filter((decision) => questionScore(q, decision) === q.total_score).length
      return { qid: q.qid, label: name, title: q.title, graded: graded.length, correct }
    })
  })
}

// calculate common deductions ranked by frequency across all graded submissions
function calculateCommonDeductions(questions, decisions, submitted) {
  const gradedSubmissions = submitted.filter((s) => s.isFullyGraded || Object.keys(s.decisions || {}).length > 0)
  const totalGraded = gradedSubmissions.length || 1
  const deductionMap = new Map()

  for (const q of questions) {
    const qid = q.qid
    const qTitle = q.title || `Q${qid}`
    const criteria = allCriteria(q)

    for (const crit of criteria) {
      const deductionAmount = Number(crit.deduction) || 0
      const labelId = crit.label_id
      const affected = []

      for (const st of submitted) {
        const studentDec = decisions[st.uid]?.[qid]
        if (!studentDec) continue
        const applied = studentDec.criteria || []
        const hasCrit = Array.isArray(applied) && applied.some((c) => String(c) === String(labelId))
        if (hasCrit) {
          affected.push({ uid: st.uid, name: st.name || st.uid })
        }
      }

      if (affected.length > 0) {
        deductionMap.set(labelId, {
          labelId,
          criterionTitle: crit.title || 'Untitled deduction',
          qid,
          questionTitle: qTitle,
          points: deductionAmount,
          studentCount: affected.length,
          percentOfGraded: Math.round((affected.length / totalGraded) * 100),
          totalPointsLost: Math.round(Math.abs(deductionAmount) * affected.length * 100) / 100,
          affectedStudents: affected,
        })
      }
    }
  }

  const list = Array.from(deductionMap.values())
  list.sort((a, b) => b.studentCount - a.studentCount || Math.abs(b.points) - Math.abs(a.points))
  return list
}

export async function fetchExamAnalytics(examId) {
  const [rubric, decisions, roster] = await Promise.all([
    fetchExamRubric(examId),
    fetchExamDecisions(examId),
    getAssignmentRoster(examId),
  ])
  const submitted = roster.students.filter((s) => s.submission)
  const totalPoints = rubricPoints(rubric.questions)

  // collect scores along with each student's section
  const studentScores = submitted.map((s) => {
    const progress = gradingProgress(rubric.questions, decisions[s.uid] ?? {})
    const isFullyGraded = Boolean(progress.questionCount && progress.gradedCount === progress.questionCount)
    const section = (s.section || '').trim() || 'Unassigned'
    return {
      uid: s.uid,
      section,
      isFullyGraded,
      earned: progress.earned,
      decisions: decisions[s.uid] ?? {},
    }
  })

  const fullyGraded = studentScores.filter((s) => s.isFullyGraded)
  const scores = fullyGraded.map((s) => s.earned).sort((a, b) => a - b)

  // group submissions by section for per-section analytics
  const sectionMap = new Map()
  for (const s of studentScores) {
    if (!sectionMap.has(s.section)) {
      sectionMap.set(s.section, [])
    }
    sectionMap.get(s.section).push(s)
  }

  const sectionStats = Array.from(sectionMap.entries()).map(([secName, members]) => {
    const secGraded = members.filter((m) => m.isFullyGraded)
    const secScores = secGraded.map((m) => m.earned).sort((a, b) => a - b)
    return {
      section: secName,
      totalCount: members.length,
      gradedCount: secGraded.length,
      average: secScores.length ? round1(secScores.reduce((sum, v) => sum + v, 0) / secScores.length) : null,
      median: secScores.length ? median(secScores) : null,
      lowest: secScores.length ? secScores[0] : null,
      highest: secScores.length ? secScores.at(-1) : null,
      stats: secScores.length
        ? {
            average: round1(secScores.reduce((sum, v) => sum + v, 0) / secScores.length),
            median: median(secScores),
            highest: secScores.at(-1),
            lowest: secScores[0],
          }
        : null,
      distribution: distribution(secScores, totalPoints),
      questions: questionPerformance(
        rubric.questions,
        members.map((m) => m.decisions),
      ),
    }
  })

  // sort sections canonically with unassigned at the end
  sectionStats.sort((a, b) => {
    if (a.section === 'Unassigned') return 1
    if (b.section === 'Unassigned') return -1
    return a.section.localeCompare(b.section, undefined, { numeric: true })
  })

  return {
    submissionCount: submitted.length,
    questionCount: topLevel(rubric.questions).length,
    totalPoints,
    fullyGraded: scores.length,
    stats: scores.length
      ? {
          average: round1(scores.reduce((sum, s) => sum + s, 0) / scores.length),
          median: median(scores),
          highest: scores.at(-1),
          lowest: scores[0],
        }
      : null,
    distribution: distribution(scores, totalPoints),
    questions: questionPerformance(
      rubric.questions,
      submitted.map((s) => decisions[s.uid] ?? {}),
    ),
    sectionStats,
    commonDeductions: calculateCommonDeductions(rubric.questions, decisions, submitted),
  }
}

export async function exportGradesToElmsCsv(examId) {}
