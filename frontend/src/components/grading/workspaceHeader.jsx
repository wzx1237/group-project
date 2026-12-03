import { Download } from 'lucide-react'
import { Avatar } from '@/components/ui/Avatar'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { formatPoints, plural } from '@/lib/rubric'
import styles from './workspaceHeader.module.css'

function formatUploaded(iso) {
  const date = new Date(iso)
  const day = date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `${day} at ${time}`
}

function status({ gradedCount, questionCount }, regradeCount) {
  if (regradeCount) return { label: 'Needs regrade', tone: 'warning' }
  if (questionCount && gradedCount === questionCount) return { label: 'Graded', tone: 'outline' }
  return gradedCount ? { label: 'In progress', tone: 'soft' } : { label: 'Not started', tone: 'neutral' }
}

// Score / points graded so far / exam total, e.g. "64 / 79 / 100 pts" with a line saying what each number is,
// so a partly graded exam isn't read as being out of 79. Once every question is graded it is just "64 / 100 pts".
function ScoreLine({ progress, totalPoints }) {
  const { earned, gradedPoints, gradedCount, questionCount } = progress
  const total = formatPoints(totalPoints)
  const questions = `${gradedCount} of ${plural(questionCount, 'question')} graded`

  if (!gradedCount) {
    return (
      <>
        <p className={styles.scoreValue}>Not graded yet</p>
        <p className={styles.meta}>
          {questions} · {total} total
        </p>
      </>
    )
  }
  if (gradedCount === questionCount) {
    return (
      <>
        <p className={styles.scoreValue} aria-label={`Score ${earned} out of ${total}`}>
          {earned} / {total}
        </p>
        <p className={styles.meta}>Score / total · all {plural(questionCount, 'question')} graded</p>
      </>
    )
  }
  return (
    <>
      <p
        className={styles.scoreValue}
        aria-label={`Score ${earned} out of ${gradedPoints} graded so far, ${total} total`}
      >
        {earned} <span className={styles.scorePart}>/ {gradedPoints} / {total}</span>
      </p>
      <p className={styles.meta}>Score / graded so far / total · {questions}</p>
    </>
  )
}

// `regradeCount` is how many open regrade queues hold one of this student's answers.
export function WorkspaceHeader({ student, uploadedAt, progress, totalPoints, backHref, onSubmit, submitting, submitDisabled, questionLabel, reportDownloadUrl = null, regradeCount = 0 }) {
  const { label, tone } = status(progress, regradeCount)

  return (
    <header className={styles.header}>
      <div className={styles.student}>
        <Avatar name={student.name} className={styles.avatar} />
        <div className={styles.details}>
          <h1 className={styles.name} title={student.name}>
            {student.name}
          </h1>
          <p className={styles.meta}>
            Student ID {student.uid} · Section {student.section || 'Unassigned'}
            {questionLabel && ` · ${questionLabel}`}
            {uploadedAt && ` · Uploaded ${formatUploaded(uploadedAt)}`}
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
        {reportDownloadUrl && (
          <Button
            href={reportDownloadUrl}
            size="sm"
            variant="outline"
            title="Download individual student report PDF"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', marginLeft: '6px' }}
          >
            <Download size={13} aria-hidden /> Report PDF
          </Button>
        )}
      </div>

      <div className={styles.progress}>
        <div className={styles.score}>
          <ScoreLine progress={progress} totalPoints={totalPoints} />
        </div>
        <nav className={styles.navigation} aria-label="Students">
          <Button href={backHref}>Back to students</Button>
          <Button variant="primary" onClick={onSubmit} disabled={submitting || submitDisabled}>
            {submitting ? 'Submitting…' : 'Submission'}
          </Button>
        </nav>
      </div>
    </header>
  )
}
