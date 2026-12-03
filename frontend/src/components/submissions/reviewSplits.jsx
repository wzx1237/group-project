'use client'

import { useState } from 'react'
import { Scissors, Merge } from 'lucide-react'
import { pageImageUrl } from '@/exam-distribution/lib/api'
import { Button } from '@/components/ui/Button'
import { plural } from '@/lib/rubric'
import { confirmation, coverPages, coversEvery, mergeWithPrevious, replacedExams, startExamAt } from '@/lib/splits'
import { pageRange } from './format'
import styles from './submissions.module.css'

const icon = { size: 13, strokeWidth: 1.6, 'aria-hidden': true }

const score = (value) => (value == null ? '' : value.toFixed(2))

const cannotMerge = (exams, index) =>
  index === 0
    ? 'This is the first exam'
    : exams[index - 1].end_page !== exams[index].start_page - 1
      ? 'The pages before this exam were removed'
      : null

// How clearly the detector told covers from other pages: a person judging a split needs this before trusting it.
function Summary({ detection }) {
  if (!detection?.pages) return null
  const { lowest_cover_score: low, highest_other_score: high, corrections } = detection
  const auto = corrections.filter((c) => !c.manual).length
  return (
    <p className={styles.reviewSummary}>
      {low != null && <>Weakest cover scored {score(low)}</>}
      {low != null && high != null && ' · '}
      {high != null && <>strongest non-cover {score(high)}</>}
      {auto > 0 && <> · {auto === 1 ? '1 page' : `${auto} pages`} corrected from the page count</>}
    </p>
  )
}

// Pages of one exam, for choosing where a new exam starts.
function PagePicker({ examId, upload, exam, number, onStart, onCancel, busy }) {
  const [chosen, setChosen] = useState(null)
  const pages = []
  for (let page = exam.start_page; page <= exam.end_page; page += 1) {
    // The first page of an exam that starts with a cover already starts an exam.
    if (page === exam.start_page && exam.starts_with_cover) continue
    pages.push(page)
  }
  return (
    <div className={styles.picker} role="group" aria-label={`Choose the first page of a new exam inside exam ${number}`}>
      <p className={styles.muted}>Pick the page a new exam starts at (a cover page). It and the pages after it become their own exam.</p>
      <div className={styles.thumbs}>
        {pages.map((page) => (
          <button
            key={page}
            type="button"
            className={styles.thumb}
            aria-pressed={chosen === page}
            aria-label={`Page ${page}`}
            onClick={() => setChosen(page)}
          >
            <img className={styles.thumbImage} src={pageImageUrl(examId, upload.id, page)} alt={`Page ${page}`} loading="lazy" />
            <span className={styles.thumbLabel}>
              Page {page}
              {upload.pages[page - 1]?.score != null && <span className={styles.muted}> · {score(upload.pages[page - 1].score)}</span>}
            </span>
          </button>
        ))}
      </div>
      <div className={styles.pickerActions}>
        <Button size="sm" variant="primary" disabled={chosen == null || busy} onClick={() => onStart(chosen)}>
          Start a new exam at page {chosen ?? '…'}
        </Button>
        <Button size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  )
}

// Fix a bad split: merge an exam into the one before it, or start a new exam at one of its pages.
export function ReviewSplits({ examId, upload, onSetCovers, working = false }) {
  const [open, setOpen] = useState(false)
  const [splitting, setSplitting] = useState(null) // id of the exam whose page picker is open
  const [saving, setSaving] = useState(false)
  const busy = saving || working

  async function apply(covers, warning = confirmation(upload, covers)) {
    if (warning && !window.confirm(warning)) return
    setSaving(true)
    const ok = await onSetCovers(upload.id, covers)
    setSaving(false)
    if (ok) setSplitting(null)
  }

  const covers = coverPages(upload)
  const exams = upload.submissions
  const size = upload.detection?.expected_pages
  const even = size ? coversEvery(upload, size) : null
  const recut = even ? replacedExams(upload, even).length > 0 : false
  const pages = size && plural(size, 'page')

  return (
    <div className={styles.reviewWrap}>
      <Button size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide splits' : 'Review splits'}
      </Button>
      {open && (
        <div className={styles.review}>
          <Summary detection={upload.detection} />
          {even && (
            <div className={styles.pickerActions}>
              <Button
                size="sm"
                disabled={busy || !recut}
                title={recut ? `Cut this PDF into exams of ${pages}, the length of the blank exam` : `Already split every ${pages}`}
                onClick={() =>
                  apply(even, [`Cut ${upload.filename} into exams of ${pages} each?`, confirmation(upload, even)].filter(Boolean).join('\n\n'))
                }
              >
                <Scissors {...icon} /> Split every {size === 1 ? 'page' : pages}
              </Button>
            </div>
          )}
          <ul className={styles.splitList} aria-label={`Exams in ${upload.filename}`}>
            {exams.map((exam, index) => (
              <li key={exam.id} className={styles.splitRow}>
                <div className={styles.splitMain}>
                  <p className={styles.examTitle}>
                    Exam {index + 1} <span className={styles.muted}>· {pageRange(exam)}</span>
                  </p>
                  <p className={styles.examMeta}>
                    {exam.page_count} {exam.page_count === 1 ? 'page' : 'pages'}
                    {exam.expected_pages ? `, expected ${exam.expected_pages}` : ''}
                    {!exam.starts_with_cover && <span className={styles.warn}> · no cover page found</span>}
                    {exam.issue && <span className={styles.warn}> · {exam.issue === 'short' ? 'a page may be missing' : 'may include another exam'}</span>}
                  </p>
                </div>
                <div className={styles.examActions}>
                  <Button
                    size="sm"
                    disabled={busy || Boolean(cannotMerge(exams, index))}
                    title={cannotMerge(exams, index) ?? undefined}
                    onClick={() => apply(mergeWithPrevious(covers, exam.start_page))}
                  >
                    <Merge {...icon} /> Merge with previous
                  </Button>
                  <Button
                    size="sm"
                    disabled={busy || (exam.start_page === exam.end_page && exam.starts_with_cover)}
                    aria-expanded={splitting === exam.id}
                    onClick={() => setSplitting(splitting === exam.id ? null : exam.id)}
                  >
                    <Scissors {...icon} /> Split
                  </Button>
                </div>
                {splitting === exam.id && (
                  <PagePicker
                    examId={examId}
                    upload={upload}
                    exam={exam}
                    number={index + 1}
                    busy={busy}
                    onStart={(page) => apply(startExamAt(covers, page))}
                    onCancel={() => setSplitting(null)}
                  />
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
