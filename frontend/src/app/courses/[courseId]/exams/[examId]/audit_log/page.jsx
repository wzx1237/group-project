'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { ChangeLog } from '@/components/audit/changeLog'
import { ExamHeader } from '@/components/exam/examHeader'
import { useCourse } from '@/context/CourseContext'
import { fetchAuditTrail } from '@/services/auditLogService'
import styles from './auditLog.module.css'

export default function AuditLogPage() {
  const { courseId, examId } = useParams()
  const { course, assignments } = useCourse() || {}
  const exam = assignments?.find((a) => a.id === examId)

  const [auditData, setAuditData] = useState({ events: [], summary: null })
  const [nextCursor, setNextCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const res = await fetchAuditTrail(examId)
        if (!ignore) {
          if (Array.isArray(res)) {
            setAuditData({ events: res, summary: null })
            setHasMore(false)
            setNextCursor(null)
          } else {
            setAuditData({ events: res?.events || [], summary: res?.summary || null })
            setHasMore(Boolean(res?.has_more))
            setNextCursor(res?.next_cursor || null)
          }
          setLoading(false)
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'Could not load audit log.')
          setLoading(false)
        }
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [examId])

  const handleRefresh = async () => {
    setLoading(true)
    try {
      const res = await fetchAuditTrail(examId)
      if (Array.isArray(res)) {
        setAuditData({ events: res, summary: null })
        setHasMore(false)
        setNextCursor(null)
      } else {
        setAuditData({ events: res?.events || [], summary: res?.summary || null })
        setHasMore(Boolean(res?.has_more))
        setNextCursor(res?.next_cursor || null)
      }
    } catch (err) {
      setError(err.message || 'Could not load audit log.')
    } finally {
      setLoading(false)
    }
  }

  const handleLoadMore = async () => {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const res = await fetchAuditTrail(examId, { before: nextCursor })
      const newEvents = Array.isArray(res) ? res : res?.events || []
      setAuditData((prev) => ({
        ...prev,
        events: [...prev.events, ...newEvents],
      }))
      setHasMore(Boolean(res?.has_more))
      setNextCursor(res?.next_cursor || null)
    } catch (err) {
      setError(err.message || 'Could not load older activity.')
    } finally {
      setLoadingMore(false)
    }
  }

  if (!exam) return <p className="status error">Exam not found.</p>

  const isInstructor = course?.role === 'instructor'

  const metaText = auditData.summary
    ? `${auditData.summary.total_actions} actions · ${auditData.summary.total_graded} answers graded`
    : `${auditData.events.length} audit events`

  return (
    <main className={styles.page}>
      <ExamHeader meta={metaText} />

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className={styles.loading}>Loading activity history & audit trail…</p>
      ) : (
        <ChangeLog
          auditEvents={auditData.events}
          summary={auditData.summary}
          canRestore={false}
          hasMore={hasMore}
          loadingMore={loadingMore}
          onLoadMore={handleLoadMore}
        />
      )}
    </main>
  )
}
