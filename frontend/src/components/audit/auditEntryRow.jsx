'use client'

import { useState } from 'react'
import { ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { Avatar } from '@/components/ui/Avatar'
import { Button } from '@/components/ui/Button'
import { formatDateTime } from '@/components/submissions/format'
import styles from './auditEntryRow.module.css'

function formatRelativeTime(iso) {
  if (!iso) return '—'
  const date = new Date(iso)
  const now = new Date()
  const diffMs = now.getTime() - date.getTime()
  if (isNaN(diffMs)) return '—'
  const diffSec = Math.floor(diffMs / 1000)
  if (diffSec < 45) return 'just now'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  const diffHours = Math.floor(diffMin / 60)
  if (diffHours < 24) return `${diffHours}h ago`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays === 1) return 'yesterday'
  if (diffDays < 7) return `${diffDays}d ago`
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

const ACTION_LABELS = {
  grade_create: { label: 'Graded', className: styles.badgeCreate },
  grade_update: { label: 'Grade updated', className: styles.badgeUpdate },
  comment_edit: { label: 'Comment edited', className: styles.badgeComment },
  rubric_edit: { label: 'Rubric updated', className: styles.badgeRubric },
  reassign: { label: 'Reassigned', className: styles.badgeReassign },
  status_change: { label: 'Status changed', className: styles.badgeStatus },
  scan_upload: { label: 'Scan uploaded', className: styles.badgeStatus },
  grade_release: { label: 'Grades released', className: styles.badgeCreate },
  grade_delete: { label: 'Grade removed', className: styles.badgeDanger },
  version_restore: { label: 'Restored', className: styles.badgeUpdate },
}

export function AuditEntryRow({ event, onRestoreVersion, canRestore = false }) {
  const [expanded, setExpanded] = useState(false)
  const [restoring, setRestoring] = useState(false)

  const actionConfig = ACTION_LABELS[event.actionType] || {
    label: event.actionType || 'Activity',
    className: styles.badgeStatus,
  }

  const hasScoreDiff =
    event.score != null && event.previousScore != null && event.score !== event.previousScore
  const scoreDelta = hasScoreDiff
    ? (event.score - event.previousScore > 0 ? '+' : '') +
      (event.score - event.previousScore).toFixed(1)
    : null

  const hasDetails =
    Boolean(event.previousValue) ||
    Boolean(event.newValue) ||
    Boolean(event.comment) ||
    Boolean(event.internalNote) ||
    Boolean(event.criteriaApplied?.length) ||
    Boolean(event.criteriaRemoved?.length)

  async function handleRestore() {
    if (!onRestoreVersion) return
    const ok = window.confirm(
      `Restore to this version?\n\nThis will apply the previous score and comments as a new grading event. Historical logs will not be erased.`
    )
    if (!ok) return
    setRestoring(true)
    try {
      await onRestoreVersion(event.eventId)
    } finally {
      setRestoring(false)
    }
  }

  return (
    <article className={styles.row}>
      <div className={styles.rowMain}>
        <div className={styles.leftGroup}>
          {/* 1. timestamp */}
          <div className={styles.timeCol} title={event.timestamp ? formatDateTime(event.timestamp) : ''}>
            <span className={styles.relativeTime}>{formatRelativeTime(event.timestamp)}</span>
            <span className={styles.fullTime}>
              {event.timestamp ? formatDateTime(event.timestamp) : '—'}
            </span>
          </div>

          {/* 2. ta actor */}
          <div className={styles.actorCol}>
            <Avatar initials={(event.actorName || event.actorId || 'TA').slice(0, 2).toUpperCase()} />
            <div className={styles.actorDetails}>
              <span className={styles.actorName} title={event.actorName}>
                {event.actorName || event.actorId || 'Unknown'}
              </span>
              <div className={styles.actorMeta}>
                {event.actorId && event.actorId !== event.actorName && (
                  <span>{event.actorId}</span>
                )}
                <span
                  className={`${styles.actorRoleBadge} ${
                    event.actorRole === 'instructor' ? styles.roleInstructor : ''
                  }`}
                >
                  {event.actorRole === 'instructor' ? 'Instructor' : 'TA'}
                </span>
              </div>
            </div>
          </div>

          {/* 3. target (student & question) */}
          {(event.studentUid || event.qid) && (
            <div className={styles.targetCol}>
              <span className={styles.targetStudent} title={event.studentName || event.studentUid}>
                {event.studentName || event.studentUid || '—'}
              </span>
              <div className={styles.targetMeta}>
                {event.studentUid && event.studentName && <span>UID: {event.studentUid}</span>}
                {event.qid && (
                  <span className={styles.questionBadge} title={event.questionTitle || event.qid}>
                    {event.qid.startsWith('Q') ? event.qid : `Q${event.qid}`}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* 4. action details */}
          <div className={styles.actionCol}>
            <span className={`${styles.actionBadge} ${actionConfig.className}`}>
              {actionConfig.label}
            </span>
            {event.score != null && (
              <span className={styles.scoreChange}>
                Score: {event.score}
                {scoreDelta && ` (${scoreDelta})`}
              </span>
            )}
            <span className={styles.actionDetails} title={event.details}>
              {event.details}
            </span>
          </div>
        </div>

        {/* 5. actions / expand */}
        <div className={styles.rightGroup}>
          {canRestore && onRestoreVersion && event.previousValue && (
            <Button
              size="sm"
              variant="outline"
              className={styles.restoreBtn}
              onClick={handleRestore}
              disabled={restoring}
              title="Restore previous version"
            >
              <RotateCcw size={12} />
              Restore
            </Button>
          )}

          {hasDetails && (
            <button
              type="button"
              className={styles.expandBtn}
              onClick={() => setExpanded((prev) => !prev)}
              aria-expanded={expanded}
              aria-label={expanded ? 'Collapse change details' : 'Expand change details'}
              title={expanded ? 'Hide details' : 'View details & diff'}
            >
              {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>
          )}
        </div>
      </div>

      {/* expanded diff / details */}
      {expanded && hasDetails && (
        <div className={styles.detailsDrawer}>
          {event.criteriaApplied && event.criteriaApplied.length > 0 && (
            <div>
              <strong>Criteria Applied (Snapshot at grading time):</strong>
              <div className={styles.criteriaDrawerList}>
                {event.criteriaApplied.map((crit, idx) => (
                  <span key={idx} className={styles.criterionPill}>
                    {crit}
                  </span>
                ))}
              </div>
            </div>
          )}
          {event.criteriaRemoved && event.criteriaRemoved.length > 0 && (
            <div>
              <strong>Criteria Removed (Snapshot at grading time):</strong>
              <div className={styles.criteriaDrawerList}>
                {event.criteriaRemoved.map((crit, idx) => (
                  <span key={idx} className={styles.criterionPill}>
                    {crit}
                  </span>
                ))}
              </div>
            </div>
          )}
          {event.comment && (
            <div>
              <strong>Student Feedback:</strong> {event.comment}
            </div>
          )}
          {event.internalNote && (
            <div>
              <strong>Grader Note:</strong> {event.internalNote}
            </div>
          )}

          <div className={styles.diffGrid}>
            <div className={styles.diffBox}>
              <div className={styles.diffTitle}>Previous State</div>
              <div className={styles.diffValue}>
                {event.previousValue
                  ? JSON.stringify(event.previousValue, null, 2)
                  : 'None (Initial entry)'}
              </div>
            </div>
            <div className={styles.diffBox}>
              <div className={styles.diffTitle}>New State</div>
              <div className={styles.diffValue}>
                {event.newValue ? JSON.stringify(event.newValue, null, 2) : 'None (Deleted)'}
              </div>
            </div>
          </div>
        </div>
      )}
    </article>
  )
}
