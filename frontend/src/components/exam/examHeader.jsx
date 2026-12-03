'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useParams, usePathname } from 'next/navigation'
import { ArrowRight, FileSpreadsheet, Pencil } from 'lucide-react'
import { ReleaseGrades } from '@/components/reports/releaseGrades'
import { formatDateTime } from '@/components/submissions/format'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { WorkflowMap } from './workflowMap'
import { examGradePath } from '@/lib/routes'
import { useCourse } from '@/context/CourseContext'
import { changeStatus } from '@/exam-distribution/lib/api'
import { ASSIGNMENT_STATUSES, ORDER, formatDue } from '@/exam-distribution/lib/status'
import { examEditPath } from '@/lib/routes'
import { gradesCsvUrl } from '@/services/reportExportService'
import styles from './examHeader.module.css'

// the title, workflow status and its next step, and the tabs shared by an exam's pages.
export function ExamHeader({ meta, onStatusChange, showGrading = true }) {
  const { courseId, examId } = useParams()
  const pathname = usePathname()
  const { course, assignments, refresh } = useCourse()
  const exam = assignments.find((a) => a.id === examId)
  const base = `/courses/${courseId}/exams/${examId}`
  const [releasing, setReleasing] = useState(false)
  const [saving, setSaving] = useState(false)
  // a refusal lists problems as they were, so it is shown only until the assignment's data is refreshed.
  const [error, setError] = useState(null)

  const role = course?.role?.toLowerCase()
  const isInstructor = role === 'instructor'
  const status = ASSIGNMENT_STATUSES[exam.status]
  const canAdvance = status?.next && status.who.includes(role)
  // instructors can move back one step; reopening a closed assignment hides its grades again.
  const previous = isInstructor && exam.status !== 'draft' ? ORDER[ORDER.indexOf(exam.status) - 1] : null

  const tabs = [
    ['upload', 'Upload'],
    ['grading-queue', 'Grading'],
    ['progress', 'Progress'],
    ['analytics', 'Analytics'],
    ['reports', 'Reports'],
    ...(isInstructor ? [['audit_log', 'Activity Log']] : []),
  ]

  async function move(target, confirm = false) {
    setSaving(true)
    setError(null)
    try {
      await changeStatus(examId, target, confirm)
      await refresh?.()
      onStatusChange?.()
    } catch (err) {
      setError({ message: err.message, exam })
    } finally {
      setSaving(false)
    }
  }

  function advance() {
    if (status.next === 'closed') setReleasing(true)
    else move(status.next)
  }

  function moveBack() {
    const label = ASSIGNMENT_STATUSES[previous].label.toLowerCase()
    const warning = exam.status === 'closed' ? ' Students will no longer see their grades.' : ''
    if (window.confirm(`Move ${exam.title} back to ${label}?${warning}`)) move(previous, true)
  }

  return (
    <header className={styles.header}>
      <div className={styles.top}>
        <div>
          <div className={styles.heading}>
            <h1 className={styles.title}>{exam.title}</h1>
            {status && <Badge tone={status.tone}>{status.label}</Badge>}
          </div>
          {course?.role === 'instructor' && (
            <div className={styles.edit}>
              <Button href={examEditPath(courseId, examId, pathname)}>
                <Pencil size={13} aria-hidden /> Edit Assignment
              </Button>
            </div>
          )}
          <p className={styles.meta}>{[exam.due && `Due ${formatDue(exam.due)}`, meta].filter(Boolean).join(' · ')}</p>
        </div>
        <div className={styles.side}>
          <WorkflowMap
            current={exam.status}
            backLabel={exam.status === 'closed' ? 'Reopen' : 'Move back'}
            forwardLabel={status?.action}
            onBack={previous ? moveBack : undefined}
            onForward={canAdvance ? advance : undefined}
            disabled={saving}
          />
          <div className={styles.actions}>
            {exam.released_at && <span className={styles.meta}>Released {formatDateTime(exam.released_at)}</span>}
            {exam.status !== 'draft' && (
              <Button href={gradesCsvUrl(examId)}>
                <FileSpreadsheet size={14} aria-hidden /> Export CSV
              </Button>
            )}
            {showGrading && (
              <Button variant="primary" href={examGradePath(String(courseId), examId, exam.kind)}>
                Open grading <ArrowRight size={14} strokeWidth={1.6} aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </div>

      {error?.exam === exam && (
        <p className={styles.error} role="alert">
          {error.message}
        </p>
      )}

      <nav className={styles.tabs} aria-label={`${exam.title} pages`}>
        {tabs.map(([path, label]) => (
          <Link
            key={path}
            href={path === 'grading-queue' ? examGradePath(String(courseId), examId, exam.kind) : `${base}/${path}`}
            className={styles.tab}
            aria-current={pathname.endsWith(`/${path}`) || (path === 'grading-queue' && pathname.includes('/grading-queue/')) ? 'page' : undefined}
          >
            {label}
          </Link>
        ))}
      </nav>

      {releasing && (
        <ReleaseGrades
          examId={examId}
          examTitle={exam.title}
          onReleased={async () => {
            setReleasing(false)
            await refresh?.()
            onStatusChange?.()
          }}
          onClose={() => setReleasing(false)}
        />
      )}
    </header>
  )
}
