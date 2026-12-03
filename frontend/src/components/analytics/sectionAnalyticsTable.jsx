import styles from '@/components/progress/progressTables.module.css'
import cards from './analytics.module.css'

// small table showing count, average, median, min, max per section plus unassigned
export function SectionAnalyticsTable({ sectionStats = [], totalPoints }) {
  if (!sectionStats.length) {
    return null
  }

  return (
    <section className={cards.card} aria-labelledby="section-stats-title">
      <div className={cards.cardHeading}>
        <h2 id="section-stats-title" className={cards.cardTitle}>
          Performance by section
        </h2>
        <span className={cards.cardMeta}>Scores across fully graded submissions</span>
      </div>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Section</th>
              <th scope="col" className={styles.number}>Graded</th>
              <th scope="col" className={styles.number}>Average</th>
              <th scope="col" className={styles.number}>Median</th>
              <th scope="col" className={styles.number}>Min</th>
              <th scope="col" className={styles.number}>Max</th>
            </tr>
          </thead>
          <tbody>
            {sectionStats.map((stat) => (
              <tr key={stat.section}>
                <th scope="row">
                  {stat.section === 'Unassigned' ? 'Unassigned' : `Section ${stat.section}`}
                </th>
                <td className={styles.number}>
                  {stat.gradedCount} {stat.totalCount !== stat.gradedCount ? `(${stat.totalCount} total)` : ''}
                </td>
                <td className={styles.number}>
                  {stat.average != null ? `${stat.average} pts` : '—'}
                </td>
                <td className={styles.number}>
                  {stat.median != null ? `${stat.median} pts` : '—'}
                </td>
                <td className={styles.number}>
                  {stat.lowest != null ? `${stat.lowest} pts` : '—'}
                </td>
                <td className={styles.number}>
                  {stat.highest != null ? `${stat.highest} pts` : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
