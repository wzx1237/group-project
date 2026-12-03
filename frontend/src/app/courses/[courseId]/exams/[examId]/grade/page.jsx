'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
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
import { gradingProgress, questionLabel, rubricPoints } from '@/lib/rubric'
import { gradingQuestions, isStudentBased } from '@/lib/gradingQueue'
import { examGradePath, questionStudentsPath } from '@/lib/routes'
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
  const { course, assignments, refresh } = useCourse()
  const params = useSearchParams()
  const selectedQid = params.get('q')
  const requestedUid = params.get('student')
  const assignment = assignments.find((a) => a.id === examId)
  const wholeAssignment = isStudentBased(assignment?.kind)
  const queueHref = examGradePath(String(courseId), examId, assignment?.kind)
  const { rubric, error: rubricError, actions, syncNotice, dismissNotice } = useRubric(examId)
  const { queues, loaded: queuesLoaded, error: queueError } = useRegradeQueues(examId)
  // Counts reload after every grade save and whenever the regrade queues change.
  const { progress: questionProgress, refresh: refreshProgress } = useQuestionProgress(examId, queues)
  const session = useGradingSession(examId, rubric?.questions ?? null, refreshProgress, queuesLoaded ? queues : null, wholeAssignment)
  const [showRegions, setShowRegions] = useState(true)
  const [showShortcuts, setShowShortcuts] = useState(false)
  // The question the keyboard is on (J / K); the number keys apply its criteria.
  const [activeQid, setActiveQid] = useState(null)
  const active = useRef(true)
  const { students, student } = session

  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  useEffect(() => {
    if ((!wholeAssignment && !selectedQid) || !requestedUid) {
      router.replace(`${queueHref}${requestedUid ? `?${new URLSearchParams({ student: requestedUid })}` : ''}`)
    }
  }, [selectedQid, requestedUid, queueHref, wholeAssignment, router])

  const gradable = gradingQuestions(rubric?.questions ?? []).filter((q) => wholeAssignment || q.qid === selectedQid)
  const activeIndex = Math.max(0, gradable.findIndex((q) => q.qid === activeQid))

  function stepQuestion(step) {
    if (!gradable.length) return
    const next = Math.min(Math.max(activeIndex + step, 0), gradable.length - 1)
    setActiveQid(gradable[next].qid)
  }

  function applyCriterion(n) {
    const question = gradable[activeIndex]
    const criterion = question?.criteria[n - 1]
    const lock = session.locks?.[question?.qid]
    if (!student || !session.loaded || session.submitting || !criterion || (lock && !lock.mine)) return
    session.toggleCriterion(question.qid, criterion.label_id)
  }

  const digits = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [String(i + 1), () => applyCriterion(i + 1)]))
  useHotkeys({
    ...(wholeAssignment && {
      j: () => stepQuestion(1),
      k: () => stepQuestion(-1),
      ArrowDown: () => stepQuestion(1),
      ArrowUp: () => stepQuestion(-1),
    }),
    '?': () => setShowShortcuts((s) => !s),
    ...(showShortcuts && { Escape: () => setShowShortcuts(false) }),
    ...digits,
  })

  if (!assignment) return <p className="status error">Exam not found.</p>

  const questions = rubric?.questions ?? []
  const selectedQuestion = gradingQuestions(questions).find((q) => q.qid === selectedQid)
  const backPath = !wholeAssignment && selectedQuestion ? questionStudentsPath(String(courseId), examId, selectedQid) : queueHref
  const backQuery = params.get('section') ? { section: params.get('section') } : {}
  const backHref = `${backPath}${params.get('section') ? `?${new URLSearchParams(backQuery)}` : ''}`
  const selectedQueues = wholeAssignment ? queues : queues.filter((q) => q.qid === selectedQid)
  const gradingScope = wholeAssignment ? gradingQuestions(questions) : selectedQuestion ? [selectedQuestion] : []
  const canSubmit = ['grading', 'in_review'].includes(assignment.status)

  async function submit() {
    if (!canSubmit || (!wholeAssignment && !selectedQuestion) || student?.uid !== requestedUid) return
    if (await session.submit(selectedQid) && active.current) {
      refresh?.()
      router.push(`${backPath}?${new URLSearchParams({ ...backQuery, submitted: student.uid })}`)
    }
  }

  if ((!wholeAssignment && !selectedQid) || !requestedUid) return <p className={styles.empty}>Opening question queue…</p>
  if (rubric && !wholeAssignment && !selectedQuestion) return <main className={styles.summary}><h1 className={styles.title}>Choose a question to grade</h1><p className={styles.meta}>Select a question or subquestion from the grading queue.</p><a href={queueHref}>Back to questions</a></main>
  if (students && student?.uid !== requestedUid) return <main className={styles.summary}><h1 className={styles.title}>Student response not found</h1><a href={backHref}>Back to students</a></main>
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
          progress={gradingProgress(gradingScope, session.decisions)}
          totalPoints={wholeAssignment ? rubricPoints(questions) : selectedQuestion?.total_score ?? 0}
          questionLabel={wholeAssignment ? assignment.title : selectedQuestion && questionLabel(questions, selectedQid)}
          backHref={backHref}
          onSubmit={submit}
          submitting={session.submitting}
          submitDisabled={!session.loaded || !canSubmit || gradingScope.some((q) => session.locks[q.qid] && !session.locks[q.qid].mine)}
          regradeCount={selectedQueues.filter((q) => q.pending_student_uids.includes(student.uid)).length}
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

      {wholeAssignment && <p className={styles.scope}>{assignment.title} · All question rubrics · {rubricPoints(questions)} total points</p>}
      {selectedQuestion && !wholeAssignment && (
        <p className={styles.scope}>
          {questionLabel(questions, selectedQid)}{selectedQuestion.title ? ` · ${selectedQuestion.title}` : ''}
          {' · '}{selectedQuestion.region ? `Answer region on page ${selectedQuestion.region.page}` : 'No answer region is set for this question; showing the full exam.'}
        </p>
      )}
      <RegradeQueueSelector queues={selectedQueues} questions={questions} href={reviewHref} />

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
              focusQid={wholeAssignment ? activeQid : selectedQid}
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
              if (!wholeAssignment && session.filter.q && result?.questions && !result.questions.some((q) => q.qid === session.filter.q)) {
                router.replace(queueHref)
              }
            }}
            focusQid={wholeAssignment ? null : selectedQid}
            scopeQid={wholeAssignment ? null : selectedQid}
            activeQid={student ? gradable[activeIndex]?.qid : null}
            headerActions={
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {syncNotice && (
                  <LiveRubricSyncBanner
                    latestBroadcast={syncNotice}
                    onDismiss={dismissNotice}
                  />
                )}
                {student && <ShortcutsHelp multipleQuestions={wholeAssignment} open={showShortcuts} onToggle={() => setShowShortcuts((shown) => !shown)} />}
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
                submitting: session.submitting,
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
