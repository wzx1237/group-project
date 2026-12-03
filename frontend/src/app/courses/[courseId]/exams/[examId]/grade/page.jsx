'use client'

import { Suspense, useState } from 'react'
import dynamic from 'next/dynamic'
import { useParams, useRouter } from 'next/navigation'
import { GradingFilterBar } from '@/components/grading/gradingFilterBar'
import { LiveRubricSyncBanner } from '@/components/grading/liveRubricSyncBanner'
import { RegradeQueueSelector } from '@/components/grading/regradeQueueSelector'
import { RubricPanel } from '@/components/grading/rubricPanel'
import { ShortcutsHelp } from '@/components/grading/shortcutsHelp'
import { WorkspaceHeader } from '@/components/grading/workspaceHeader'
import { useCourse } from '@/context/CourseContext'
import { submissionUrl } from '@/exam-distribution/lib/api'
import { formatDue } from '@/exam-distribution/lib/status'
import { useGradingSession } from '@/hooks/useGradingSession'
import { useRegradeQueues } from '@/hooks/useRegradeQueues'
import { useQuestionProgress } from '@/hooks/useQuestionProgress'
import { useRubric } from '@/hooks/useRubric'
import { useHotkeys } from '@/lib/hotkeys'
import { filteredQuestions } from '@/lib/gradingFilter'
import { gradableQuestions, gradingProgress, rubricPoints } from '@/lib/rubric'
import * as regradeService from '@/services/regradeService'
import { reportUrl } from '@/services/reportExportService'
import styles from './gradingWorkspace.module.css'

// PDF.js needs the browser, so the viewer isn't rendered on the server.
const PdfCanvasViewer = dynamic(() => import('@/components/grading/pdfCanvasViewer').then((m) => m.PdfCanvasViewer), {
  ssr: false,
})

function GradingWorkspace() {
  const { courseId, examId } = useParams()
  const router = useRouter()
  const { course, assignments } = useCourse()
  const assignment = assignments.find((a) => a.id === examId)
  const { rubric, error: rubricError, actions, syncNotice, dismissNotice } = useRubric(examId)
  const { queues, loaded: queuesLoaded, error: queueError } = useRegradeQueues(examId)
  // Counts reload after every grade save and whenever the regrade queues change.
  const { progress: questionProgress, refresh: refreshProgress } = useQuestionProgress(examId, queues)
  const session = useGradingSession(examId, rubric?.questions ?? null, refreshProgress, queuesLoaded ? queues : null)
  const [showRegions, setShowRegions] = useState(true)
  const [showShortcuts, setShowShortcuts] = useState(false)
  // The question the keyboard is on (J / K); the number keys apply its criteria.
  const [activeQid, setActiveQid] = useState(null)
  const { students, student, index } = session

  const gradable = gradableQuestions(rubric?.questions ?? [])
  const activeIndex = gradable.findIndex((q) => q.qid === activeQid)
  const filterStart = session.filter.q ? filteredQuestions(rubric?.questions ?? [], session.filter.q)[0]?.qid : null

  function stepQuestion(step) {
    if (!gradable.length) return
    // The first press starts at the filtered question, or at the first or last question.
    const from = activeIndex >= 0 ? activeIndex : gradable.findIndex((q) => q.qid === filterStart)
    const next = from < 0 ? (step > 0 ? 0 : gradable.length - 1) : Math.min(Math.max(from + step, 0), gradable.length - 1)
    setActiveQid(gradable[next].qid)
  }

  function applyCriterion(n) {
    const question = gradable[activeIndex]
    const criterion = question?.criteria[n - 1]
    const lock = session.locks?.[question?.qid]
    if (!student || !session.loaded || !criterion || (lock && !lock.mine)) return
    session.toggleCriterion(question.qid, criterion.label_id)
  }

  const digits = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), () => applyCriterion(i + 1)]))
  useHotkeys({
    j: () => stepQuestion(1),
    k: () => stepQuestion(-1),
    ArrowDown: () => stepQuestion(1),
    ArrowUp: () => stepQuestion(-1),
    n: () => students && index < students.length - 1 && session.goTo(index + 1),
    p: () => index > 0 && session.goTo(index - 1),
    ArrowRight: () => students && index < students.length - 1 && session.goTo(index + 1),
    ArrowLeft: () => index > 0 && session.goTo(index - 1),
    '?': () => setShowShortcuts((s) => !s),
    ...(showShortcuts && { Escape: () => setShowShortcuts(false) }),
    ...digits,
  })

  if (!assignment) return <p className="status error">Exam not found.</p>

  const questions = rubric?.questions ?? []
  const upload = student && assignment.uploads?.find((u) => u.id === student.submission.upload_id)
  const scan = upload?.submissions?.find((s) => s.id === student.submission.submission_id)
  const error = rubricError || session.error || queueError

  const reviewHref = (queueId, studentUid) =>
    `/courses/${courseId}/exams/${examId}/regrade/${queueId}${studentUid ? `?${new URLSearchParams({ student: studentUid })}` : ''}`
  const regrade = {
    queues,
    href: reviewHref,
    open: (queue) => router.push(reviewHref(queue.id)),
    flag: (qid, body) =>
      regradeService.flagForRegrade(examId, { qid, ...body }).then((queue) => router.push(reviewHref(queue.id))),
  }

  return (
    <main className={styles.workspace}>
      {student ? (
        <WorkspaceHeader
          student={student}
          uploadedAt={upload?.uploaded_at}
          progress={gradingProgress(questions, session.decisions)}
          totalPoints={rubricPoints(questions)}
          position={{ index, count: students.length }}
          onPrevious={() => session.goTo(index - 1)}
          onNext={() => session.goTo(index + 1)}
          regradeCount={queues.filter((q) => q.pending_student_uids.includes(student.uid)).length}
          reportDownloadUrl={student?.uid ? reportUrl(examId, student.uid, true) : null}
        />
      ) : (
        <header className={styles.summary}>
          <h1 className={styles.title}>{assignment.title}</h1>
          <p className={styles.meta}>
            {course.code} · Due {formatDue(assignment.due)}
            {students && (session.total ? ' · No exams match this filter' : ' · No scanned exams to grade yet')}
          </p>
        </header>
      )}

      {rubric && (
        <GradingFilterBar
          courseId={courseId}
          questions={questions}
          queues={queues}
          sections={session.sections}
          filter={session.filter}
          onChange={session.setFilter}
          count={students?.length}
          total={session.total}
        />
      )}

      <RegradeQueueSelector queues={queues} questions={questions} href={reviewHref} />

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.split}>
        <section className={styles.viewer} aria-label="Student exam">
          {student ? (
            <PdfCanvasViewer
              url={submissionUrl(examId, student.submission.upload_id, student.submission.submission_id)}
              filename={scan?.filename ?? `${student.name}'s exam`}
              questions={questions}
              focusQid={activeQid ?? session.filter.q}
              showRegions={showRegions}
              onToggleRegions={() => setShowRegions((shown) => !shown)}
            />
          ) : (
            <p className={styles.empty}>{students ? 'No submission selected' : 'Loading submissions…'}</p>
          )}
        </section>
        {rubric ? (
          <RubricPanel
            className={styles.rubric}
            examId={examId}
            examTitle={assignment.title}
            course={course}
            allowSubquestions={false}
            canModifyQuestions={assignment.status === 'draft'}
            canModifyRubric={assignment.status !== 'closed'}
            onImported={(result) => {
              refreshProgress()
              if (session.filter.q && result?.questions && !result.questions.some((q) => q.qid === session.filter.q)) {
                session.setFilter({ ...session.filter, q: null, criterion: null })
              }
            }}
            focusQid={session.filter.q}
            activeQid={student ? activeQid : null}
            headerActions={
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {syncNotice && (
                  <LiveRubricSyncBanner
                    latestBroadcast={syncNotice}
                    onDismiss={dismissNotice}
                  />
                )}
                {student && <ShortcutsHelp open={showShortcuts} onToggle={() => setShowShortcuts((shown) => !shown)} />}
              </div>
            }
            questions={questions}
            submissionCount={students?.length ?? 0}
            actions={actions}
            regrade={regrade}
            questionProgress={questionProgress}
            grading={
              student && {
                studentUid: student.uid,
                loaded: session.loaded,
                decisions: session.decisions,
                examComment: session.examComment,
                onToggleCriterion: session.toggleCriterion,
                onSaveNotes: session.saveNotes,
                onSaveExamComment: session.saveExamComment,
                locks: session.locks,
                onTakeOver: session.takeOver,
              }
            }
          />
        ) : (
          <p className={styles.loading}>Loading rubric…</p>
        )}
      </div>
    </main>
  )
}

export default function GradingWorkspacePage() {
  return (
    <Suspense>
      <GradingWorkspace />
    </Suspense>
  )
}
