'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Filter, Info } from 'lucide-react'
import { CommonDeductionsTable } from '@/components/analytics/commonDeductionsTable'
import { QuestionPerformanceCard } from '@/components/analytics/questionPerformanceCard'
import { ScoreDistributionChart } from '@/components/analytics/scoreDistributionChart'
import { SectionAnalyticsTable } from '@/components/analytics/sectionAnalyticsTable'
import { SummaryStatCards } from '@/components/analytics/summaryStatCards'
import { ExamHeader } from '@/components/exam/examHeader'
import { examGradePath } from '@/lib/routes'
import { formatPoints, plural } from '@/lib/rubric'
import { fetchExamAnalytics } from '@/services/analyticsService'
import styles from './analytics.module.css'

export default function ExamAnalyticsPage() {
  const router = useRouter()
  const { courseId, examId } = useParams()
  const [analytics, setAnalytics] = useState(null)
  const [selectedSection, setSelectedSection] = useState('')
  const [error, setError] = useState('')

  const handleOpenStudentWorkspace = (uid, qid) => {
    router.push(`${examGradePath(courseId, examId)}?student=${uid}&question=${qid}`)
  }

  useEffect(() => {
    fetchExamAnalytics(examId)
      .then(setAnalytics)
      .catch((err) => setError(err.message))
  }, [examId])

  // pick section-specific slice or overall class stats
  const activeSectionData = selectedSection && analytics?.sectionStats
    ? analytics.sectionStats.find((s) => s.section === selectedSection)
    : null

  const displayStats = activeSectionData ? activeSectionData.stats : analytics?.stats
  const displayDistribution = activeSectionData ? activeSectionData.distribution : analytics?.distribution
  const displayQuestions = activeSectionData ? activeSectionData.questions : analytics?.questions
  const displayFullyGraded = activeSectionData ? activeSectionData.gradedCount : analytics?.fullyGraded

  return (
    <main className={styles.page}>
      <ExamHeader
        meta={
          analytics &&
          `${plural(analytics.submissionCount, 'submission')} · ${plural(analytics.questionCount, 'question')} · ${formatPoints(analytics.totalPoints)}`
        }
      />

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {analytics ? (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', margin: '4px 0 12px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 500, color: 'var(--fg)' }}>
              <Filter size={15} style={{ color: 'var(--fg-secondary)' }} />
              Filter charts by section:
              <select
                aria-label="Filter analytics by section"
                value={selectedSection}
                onChange={(e) => setSelectedSection(e.target.value)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  background: 'var(--surface)',
                  color: 'var(--fg)',
                  fontSize: '13px',
                }}
              >
                <option value="">All sections</option>
                {analytics.sectionStats.map((s) => (
                  <option key={s.section} value={s.section}>
                    {s.section === 'Unassigned' ? 'Unassigned' : `Section ${s.section}`}
                  </option>
                ))}
              </select>
            </label>
            {selectedSection && (
              <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
                Showing {displayFullyGraded} of {analytics.fullyGraded} graded submissions
              </span>
            )}
          </div>

          <SummaryStatCards stats={displayStats} totalPoints={analytics.totalPoints} />

          <CommonDeductionsTable
            deductions={analytics.commonDeductions}
            onOpenStudentWorkspace={handleOpenStudentWorkspace}
          />

          <SectionAnalyticsTable sectionStats={analytics.sectionStats} totalPoints={analytics.totalPoints} />

          <ScoreDistributionChart
            distribution={displayDistribution}
            fullyGraded={displayFullyGraded}
            totalPoints={analytics.totalPoints}
          />

          <QuestionPerformanceCard questions={displayQuestions} />
        </>
      ) : (
        !error && <p className={styles.loading}>Loading analytics…</p>
      )}
    </main>
  )
}
