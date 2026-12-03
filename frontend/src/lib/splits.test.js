import { describe, expect, it } from 'vitest'
import { confirmation, coverPages, examRanges, mergeWithPrevious, replacedExams, startExamAt } from './splits'

const pages = (covers, total) => Array.from({ length: total }, (_, i) => ({ page: i + 1, is_cover: covers.includes(i + 1) }))
const exam = (id, start_page, end_page, state, starts_with_cover = true) => ({
  id,
  start_page,
  end_page,
  starts_with_cover,
  match: state ? { state } : undefined,
})
// Six pages, covers on 1, 2, 4, 5 and 6: exams 1, 2-3, 4, 5 and 6.
const upload = {
  pages: pages([1, 2, 4, 5, 6], 6),
  submissions: [exam('001', 1, 1, 'matched'), exam('002', 2, 3, 'needs_review'), exam('003', 4, 4, 'assigned'), exam('004', 5, 5), exam('005', 6, 6)],
}

describe('coverPages', () => {
  it('lists the pages detected as covers', () => expect(coverPages(upload)).toEqual([1, 2, 4, 5, 6]))
})

describe('editing the cover list', () => {
  it('merges an exam into the one before it', () => expect(mergeWithPrevious([1, 2, 4, 5, 6], 4)).toEqual([1, 2, 5, 6]))
  it('starts a new exam at a page, keeping the list sorted and unique', () => {
    expect(startExamAt([1, 2, 4, 5, 6], 3)).toEqual([1, 2, 3, 4, 5, 6])
    expect(startExamAt([1, 2, 4], 4)).toEqual([1, 2, 4])
    expect(startExamAt([2, 4], 1)).toEqual([1, 2, 4])
  })
})

describe('examRanges', () => {
  it('makes an exam per cover', () => expect(examRanges([1, 2, 4, 5, 6], 6)).toEqual([[1, 1, true], [2, 3, true], [4, 4, true], [5, 5, true], [6, 6, true]]))
  it('keeps pages before the first cover as an exam without one', () => expect(examRanges([3], 5)).toEqual([[1, 2, false], [3, 5, true]]))
})

describe('replacedExams', () => {
  it('is empty for the same covers', () => expect(replacedExams(upload, [1, 2, 4, 5, 6])).toEqual([]))
  it('is the exam that is split', () => expect(replacedExams(upload, [1, 2, 3, 4, 5, 6]).map((e) => e.id)).toEqual(['002']))
  it('is every exam in a merge', () => expect(replacedExams(upload, [1, 5, 6]).map((e) => e.id)).toEqual(['001', '002', '003']))
})

describe('confirmation', () => {
  it('asks nothing when no matched exam is replaced', () => expect(confirmation(upload, [1, 2, 3, 4, 5, 6])).toBeNull())
  it('warns when a matched or assigned exam is replaced', () => {
    expect(confirmation(upload, [1, 2, 5, 6])).toMatch(/replaces an exam already matched or assigned to a student/)
    expect(confirmation(upload, [1, 5, 6])).toMatch(/replaces 2 exams/)
  })
})
