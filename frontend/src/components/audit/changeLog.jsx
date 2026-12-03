'use client'

import { useMemo, useState } from 'react'
import { Filter, Search, UserCheck, X } from 'lucide-react'
import { Avatar } from '@/components/ui/Avatar'
import { AuditEntryRow } from './auditEntryRow'
import styles from './changeLog.module.css'

/**
 * slide-out drawer or page view displaying the append-only audit trail and ta activity for an exam.
 * @param {Object} props
 * @param {boolean} [props.isOpen=true] - Whether drawer is open (always true for page view)
 * @param {Array<Object>} props.auditEvents - List of chronological audit events
 * @param {Object} [props.summary] - Aggregated activity metrics and per-TA breakdown
 * @param {(eventId: string) => Promise<void>} [props.onRestoreVersion] - Restores a prior state
 * @param {() => void} [props.onClose] - Closes the slide-out drawer if in drawer mode
 * @param {boolean} [props.canRestore=false] - Whether user has permission to restore versions
 * @param {boolean} [props.hasMore=false] - Whether there are older events available to page
 * @param {boolean} [props.loadingMore=false] - Whether older events are currently being fetched
 * @param {() => void} [props.onLoadMore] - Handler to fetch older events using cursor
 */
export function ChangeLog({
  isOpen = true,
  auditEvents = [],
  summary = null,
  onRestoreVersion,
  onClose,
  canRestore = false,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}) {
  const [selectedGrader, setSelectedGrader] = useState('')
  const [selectedQid, setSelectedQid] = useState('')
  const [selectedAction, setSelectedAction] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  // derive unique question ids and action types from the events if not in summary
  const availableQuestions = useMemo(() => {
    const qids = new Set()
    auditEvents.forEach((e) => {
      if (e.qid) qids.add(e.qid)
    })
    return Array.from(qids).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  }, [auditEvents])

  // filter events based on active filters
  const filteredEvents = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return auditEvents.filter((ev) => {
      if (selectedGrader && ev.actorId !== selectedGrader) return false
      if (selectedQid && ev.qid !== selectedQid) return false
      if (selectedAction && ev.actionType !== selectedAction) return false
      if (query) {
        const studentMatch =
          (ev.studentName && ev.studentName.toLowerCase().includes(query)) ||
          (ev.studentUid && ev.studentUid.toLowerCase().includes(query))
        const actorMatch =
          (ev.actorName && ev.actorName.toLowerCase().includes(query)) ||
          (ev.actorId && ev.actorId.toLowerCase().includes(query))
        const detailMatch = ev.details && ev.details.toLowerCase().includes(query)
        if (!studentMatch && !actorMatch && !detailMatch) return false
      }
      return true
    })
  }, [auditEvents, selectedGrader, selectedQid, selectedAction, searchQuery])

  if (isOpen === false) return null

  const isDrawer = Boolean(onClose)

  const isFiltered = Boolean(selectedGrader || selectedQid || selectedAction || searchQuery.trim())

  const clearFilters = () => {
    setSelectedGrader('')
    setSelectedQid('')
    setSelectedAction('')
    setSearchQuery('')
  }

  const tas = summary?.tas || []

  const content = (
    <div className={styles.container}>
      {/* 1. ta activity & overview summary */}
      {summary && (
        <section className={styles.summarySection} aria-label="TA grading activity overview">
          <div className={styles.statCardsGrid}>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Total Grading Actions</span>
              <span className={styles.statValue}>{summary.total_actions ?? auditEvents.length}</span>
              <span className={styles.statSubtext}>Recorded change events</span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Graded Submissions</span>
              <span className={styles.statValue}>{summary.total_graded ?? '—'}</span>
              <span className={styles.statSubtext}>
                Across {summary.unique_students ?? '—'} students
              </span>
            </div>
            <div className={styles.statCard}>
              <span className={styles.statLabel}>Course Staff & TAs</span>
              <span className={styles.statValue}>{tas.length}</span>
              <span className={styles.statSubtext}>
                {tas.filter((t) => t.graded_count > 0).length} actively graded
              </span>
            </div>
          </div>

          {/* ta breakdown cards */}
          {tas.length > 0 && (
            <div>
              <div className={styles.taGridHeader}>
                <h3 className={styles.taGridTitle}>Teaching Assistant Activity</h3>
                <span className={styles.taGridSubtitle}>
                  Click a TA card to filter their activity
                </span>
              </div>
              <div className={styles.taCardsGrid}>
                {tas.map((ta) => {
                  const isSelected = selectedGrader === ta.directory_id
                  return (
                    <div
                      key={ta.directory_id}
                      className={`${styles.taCard} ${isSelected ? styles.taCardSelected : ''}`}
                      onClick={() =>
                        setSelectedGrader((prev) =>
                          prev === ta.directory_id ? '' : ta.directory_id
                        )
                      }
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          setSelectedGrader((prev) =>
                            prev === ta.directory_id ? '' : ta.directory_id
                          )
                        }
                      }}
                      aria-pressed={isSelected}
                    >
                      <div className={styles.taCardTop}>
                        <Avatar initials={(ta.name || ta.directory_id).slice(0, 2).toUpperCase()} />
                        <div className={styles.taCardInfo}>
                          <span className={styles.taCardName} title={ta.name}>
                            {ta.name}
                          </span>
                          <span className={styles.taCardRole}>
                            {ta.directory_id} ·{' '}
                            <strong>{ta.role === 'instructor' ? 'Instructor' : 'TA'}</strong>
                          </span>
                        </div>
                      </div>

                      <div className={styles.taStatsRow}>
                        <span className={styles.taGradedCount}>
                          {ta.graded_count} {ta.graded_count === 1 ? 'answer' : 'answers'} graded
                        </span>
                        <span className={styles.taLastActive}>
                          {ta.last_active
                            ? new Date(ta.last_active).toLocaleDateString('en-US', {
                                month: 'short',
                                day: 'numeric',
                              })
                            : 'No grading yet'}
                        </span>
                      </div>

                      {ta.questions && ta.questions.length > 0 && (
                        <div className={styles.taQuestionsList}>
                          {ta.questions.map((q) => (
                            <span key={q} className={styles.taQuestionPill}>
                              {q.startsWith('Q') ? q : `Q${q}`}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 2. filters & search bar */}
      <section className={styles.toolbarCard} aria-label="Filter activity log">
        <div className={styles.filterGroup}>
          <Filter size={15} color="#718084" aria-hidden />

          {/* grader dropdown */}
          <select
            className={styles.select}
            aria-label="Filter by grader"
            value={selectedGrader}
            onChange={(e) => setSelectedGrader(e.target.value)}
          >
            <option value="">All graders</option>
            {tas.map((ta) => (
              <option key={ta.directory_id} value={ta.directory_id}>
                {ta.name} ({ta.directory_id})
              </option>
            ))}
          </select>

          {/* question dropdown */}
          <select
            className={styles.select}
            aria-label="Filter by question"
            value={selectedQid}
            onChange={(e) => setSelectedQid(e.target.value)}
          >
            <option value="">All questions</option>
            {availableQuestions.map((qid) => (
              <option key={qid} value={qid}>
                {qid.startsWith('Q') ? qid : `Q${qid}`}
              </option>
            ))}
          </select>

          {/* action type dropdown */}
          <select
            className={styles.select}
            aria-label="Filter by action type"
            value={selectedAction}
            onChange={(e) => setSelectedAction(e.target.value)}
          >
            <option value="">All action types</option>
            <option value="grade_create">Initial grades</option>
            <option value="grade_update">Grade modifications</option>
            <option value="comment_edit">Comment updates</option>
            <option value="rubric_edit">Rubric changes</option>
            <option value="reassign">Reassignments</option>
            <option value="status_change">Status changes</option>
          </select>

          {/* search box */}
          <input
            type="search"
            className={styles.searchInput}
            placeholder="Search student name, UID, or keyword…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search activity log"
          />

          {isFiltered && (
            <button
              type="button"
              className={styles.clearBtn}
              onClick={clearFilters}
              aria-label="Clear active filters"
            >
              <X size={14} /> Clear filters
            </button>
          )}
        </div>
      </section>

      {/* 3. chronological audit events timeline */}
      <section className={styles.timelineCard} aria-labelledby="audit-timeline-title">
        <div className={styles.timelineHeader}>
          <span id="audit-timeline-title">Audit Log & Activity History</span>
          <span>
            {filteredEvents.length} {filteredEvents.length === 1 ? 'event' : 'events'}
            {isFiltered && ` (filtered from ${auditEvents.length})`}
          </span>
        </div>

        <div className={styles.eventsList}>
          {filteredEvents.length === 0 ? (
            <div className={styles.emptyState}>
              <p>No activity events found matching your criteria.</p>
              {isFiltered && (
                <button
                  type="button"
                  className={styles.clearBtn}
                  onClick={clearFilters}
                  style={{ margin: '8px auto 0' }}
                >
                  Reset filters
                </button>
              )}
            </div>
          ) : (
            filteredEvents.map((event) => (
              <AuditEntryRow
                key={event.eventId}
                event={event}
                onRestoreVersion={onRestoreVersion}
                canRestore={canRestore}
              />
            ))
          )}

          {hasMore && onLoadMore && (
            <div className={styles.loadMoreContainer}>
              <button
                type="button"
                className={styles.loadMoreBtn}
                onClick={onLoadMore}
                disabled={loadingMore}
              >
                {loadingMore ? 'Loading older activity…' : 'Load older activity'}
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  )

  if (isDrawer) {
    return (
      <div className={styles.drawerBackdrop} role="dialog" aria-modal="true">
        <div className={styles.drawerPanel}>
          <header className={styles.drawerHeader}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <UserCheck size={18} color="#16756b" />
              <h2 className={styles.drawerTitle}>Activity Log & Audit Trail</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close activity log drawer"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '4px' }}
            >
              <X size={20} color="#718084" />
            </button>
          </header>
          <div className={styles.drawerBody}>{content}</div>
        </div>
      </div>
    )
  }

  return content
}
