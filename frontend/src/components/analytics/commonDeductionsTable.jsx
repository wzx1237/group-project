import { useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import styles from '@/components/progress/progressTables.module.css'
import cards from './analytics.module.css'

// interactive table ranking the most common rubric deductions across the exam
export function CommonDeductionsTable({ deductions = [], onOpenStudentWorkspace }) {
  const [expandedId, setExpandedId] = useState(null)

  if (!deductions || deductions.length === 0) {
    return (
      <section className={cards.card} aria-labelledby="common-deductions-title">
        <div className={cards.cardHeading}>
          <h2 id="common-deductions-title" className={cards.cardTitle}>
            Most common rubric deductions
          </h2>
          <span className={cards.cardMeta}>Top deductions applied during grading</span>
        </div>
        <p style={{ margin: '12px 0', color: 'var(--muted)', fontSize: '13px' }}>
          No deductions have been applied yet.
        </p>
      </section>
    )
  }

  const toggleExpand = (id) => {
    setExpandedId((prev) => (prev === id ? null : id))
  }

  return (
    <section className={cards.card} aria-labelledby="common-deductions-title">
      <div className={cards.cardHeading}>
        <h2 id="common-deductions-title" className={cards.cardTitle}>
          Most common rubric deductions
        </h2>
        <span className={cards.cardMeta}>
          Ranked by frequency across graded submissions (KPI: top 3 deductions)
        </span>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col" style={{ width: '40px' }}>#</th>
              <th scope="col">Question</th>
              <th scope="col">Deduction / Criterion</th>
              <th scope="col" className={styles.number}>Points</th>
              <th scope="col" className={styles.number}>Students</th>
              <th scope="col" style={{ width: '90px' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {deductions.map((item, index) => {
              const isExpanded = expandedId === item.labelId
              return (
                <tr key={item.labelId || `${item.qid}-${index}`} style={{ verticalAlign: 'middle' }}>
                  <th scope="row" style={{ fontWeight: 600, color: 'var(--fg-secondary)' }}>
                    {index + 1}
                  </th>
                  <td style={{ fontWeight: 500 }}>
                    {item.questionTitle ? `${item.questionTitle}` : `Q${item.qid}`}
                  </td>
                  <td>
                    <div style={{ fontWeight: 500, color: 'var(--fg)' }}>{item.criterionTitle}</div>
                    {isExpanded && item.affectedStudents?.length > 0 && (
                      <div
                        style={{
                          marginTop: '8px',
                          padding: '8px',
                          borderRadius: '6px',
                          background: 'var(--surface-hover)',
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: '6px',
                        }}
                      >
                        {item.affectedStudents.map((st) => (
                          <button
                            key={st.uid}
                            type="button"
                            onClick={() => onOpenStudentWorkspace?.(st.uid, item.qid)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              fontSize: '12px',
                              borderRadius: '4px',
                              border: '1px solid var(--border)',
                              background: 'var(--surface)',
                              color: 'var(--fg)',
                              cursor: 'pointer',
                            }}
                            title={`Open ${st.name || st.uid} in grading workspace`}
                          >
                            <span>{st.name || st.uid}</span>
                            <ExternalLink size={10} style={{ color: 'var(--muted)' }} />
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className={styles.number} style={{ color: item.points < 0 ? 'var(--danger)' : 'var(--fg)' }}>
                    {item.points < 0 ? `${item.points}` : `+${item.points}`} pts
                  </td>
                  <td className={styles.number}>
                    {item.studentCount} ({item.percentOfGraded}%)
                  </td>
                  <td>
                    {item.affectedStudents?.length > 0 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleExpand(item.labelId)}
                        style={{ padding: '2px 6px', fontSize: '11px', display: 'flex', alignItems: 'center', gap: '2px' }}
                      >
                        {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {isExpanded ? 'Hide' : 'Students'}
                      </Button>
                    ) : (
                      <span style={{ fontSize: '11px', color: 'var(--muted)' }}>—</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
