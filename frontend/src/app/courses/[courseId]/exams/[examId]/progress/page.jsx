'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ExamHeader } from '@/components/exam/examHeader'
import { QuestionProgressTable, StudentProgressTable } from '@/components/progress/progressTables'
import cards from '@/components/submissions/submissions.module.css'
import { useCourse } from '@/context/CourseContext'
import { examGradePath } from '@/lib/routes'
import { plural } from '@/lib/rubric'
import { fetchExamProgress } from '@/services/gradingDecisionService'
import styles from './progress.module.css'

// Where grading stands for the whole exam, by question and by student. Open to any TA or instructor in the course.
export default function GradingProgressPage() {
  const { courseId, examId } = useParams()
  const { assignments } = useCourse()
  const exam = assignments.find((a) => a.id === examId)
  const [progress, setProgress] = useState(null)
  const [selectedSection, setSelectedSection] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetchExamProgress(examId)
      .then(setProgress)
      .catch((err) => setError(err.message))
  }, [examId])

  if (!exam) return <p className="status error">Exam not found.</p>

  // distinct sections in student progress
  const sections = Array.from(
    new Set((progress?.students ?? []).map((s) => (s.section || '').trim()).filter(Boolean))
  ).sort()

  const filteredStudents = (progress?.students ?? []).filter((s) => {
    if (!selectedSection) return true
    const sec = (s.section || '').trim().toLowerCase()
    if (['unassigned', 'none', 'no-section'].includes(selectedSection.toLowerCase())) {
      return !sec
    }
    return sec === selectedSection.trim().toLowerCase()
  })

  const graded = filteredStudents.filter((s) => s.status === 'graded').length
  const gradeHref = (uid) => `${examGradePath(String(courseId), examId, exam.kind)}?${new URLSearchParams({ student: uid })}`

  return (
    <main className={styles.page}>
      <ExamHeader
        meta={progress && `${graded} of ${plural(filteredStudents.length, 'exam')} fully graded`}
      />

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {exam.status === 'draft' && <p className={styles.notice}>Grading hasn’t started: {exam.title} is still a draft.</p>}

      {progress ? (
        <>
          <section className={cards.card} aria-labelledby="by-question">
            <div className={cards.cardHeading}>
              <h2 id="by-question" className={cards.cardTitle}>
                Progress by question
              </h2>
            </div>
            <QuestionProgressTable questions={progress.questions} />
          </section>

          <section className={cards.card} aria-labelledby="by-student">
            <div className={cards.cardHeading}>
              <h2 id="by-student" className={cards.cardTitle}>
                Progress by student
              </h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <select
                  aria-label="Filter by section"
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '6px',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--fg)',
                    fontSize: '13px',
                  }}
                >
                  <option value="">All sections</option>
                  {sections.map((sec) => (
                    <option key={sec} value={sec}>
                      Section {sec}
                    </option>
                  ))}
                  <option value="unassigned">Unassigned</option>
                </select>
                <span className={cards.cardMeta}>✓ graded · ↻ regrade · … in progress · — not started</span>
              </div>
            </div>
            <StudentProgressTable students={filteredStudents} questions={progress.questions} gradeHref={gradeHref} />
          </section>
        </>
      ) : (
        !error && <p className={styles.loading}>Loading progress…</p>
      )}
    </main>
  )
}
