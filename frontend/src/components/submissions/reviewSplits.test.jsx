// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReviewSplits } from './reviewSplits'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const pages = [1, 2, 3, 4, 5, 6].map((page) => ({ page, score: [0.9, 0.8, 0, 0.85, 0.7, 0.9][page - 1], is_cover: [1, 2, 4, 5, 6].includes(page) }))
const exam = (id, start_page, end_page, state) => ({
  id,
  start_page,
  end_page,
  starts_with_cover: true,
  page_count: end_page - start_page + 1,
  expected_pages: 1,
  issue: end_page - start_page + 1 > 1 ? 'long' : null,
  match: { state },
})
const upload = {
  id: 'u1',
  filename: 'scans.pdf',
  pages,
  submissions: [exam('001', 1, 1, 'needs_review'), exam('002', 2, 3, 'needs_review'), exam('003', 4, 4, 'matched')],
  detection: { pages: 6, lowest_cover_score: 0.7, highest_other_score: 0, corrections: [] },
}

function open(onSetCovers = vi.fn(() => Promise.resolve(true)), record = upload) {
  render(<ReviewSplits examId="quiz-1" upload={record} onSetCovers={onSetCovers} />)
  fireEvent.click(screen.getByRole('button', { name: 'Review splits' }))
  return onSetCovers
}

describe('ReviewSplits', () => {
  it('is closed until asked for, then lists each exam with its pages and warnings', () => {
    render(<ReviewSplits examId="quiz-1" upload={upload} onSetCovers={vi.fn()} />)
    expect(screen.queryByText('Exam 2')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Review splits' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText(/Weakest cover scored 0\.70/)).toBeTruthy()
    expect(screen.getByText(/may include another exam/)).toBeTruthy()
  })

  it('merges an exam into the previous one by sending the cover list without its first page', async () => {
    const onSetCovers = open()
    fireEvent.click(screen.getAllByRole('button', { name: /Merge with previous/ })[1])
    await waitFor(() => expect(onSetCovers).toHaveBeenCalledWith('u1', [1, 4, 5, 6]))
  })

  it('cannot merge the first exam', () => {
    open()
    expect(screen.getAllByRole('button', { name: /Merge with previous/ })[0].disabled).toBe(true)
  })

  it('splits an exam at the chosen page', async () => {
    const onSetCovers = open()
    fireEvent.click(screen.getAllByRole('button', { name: /Split/ })[1])
    const start = screen.getByRole('button', { name: /Start a new exam at page/ })
    expect(start.disabled).toBe(true)
    expect(screen.queryByRole('button', { name: 'Page 2' })).toBeNull() // the exam's own cover page
    fireEvent.click(screen.getByRole('button', { name: 'Page 3' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start a new exam at page 3' }))
    await waitFor(() => expect(onSetCovers).toHaveBeenCalledWith('u1', [1, 2, 3, 4, 5, 6]))
  })

  it('does not offer to split a one-page exam', () => {
    open()
    expect(screen.getAllByRole('button', { name: /Split/ })[0].disabled).toBe(true)
  })

  it('asks before replacing an exam that is already matched, and does nothing if declined', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const onSetCovers = open()
    fireEvent.click(screen.getAllByRole('button', { name: /Merge with previous/ })[2]) // exam 3 is matched
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/already matched or assigned/))
    expect(onSetCovers).not.toHaveBeenCalled()
  })

  it('goes ahead when the person confirms', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onSetCovers = open()
    fireEvent.click(screen.getAllByRole('button', { name: /Merge with previous/ })[2])
    await waitFor(() => expect(onSetCovers).toHaveBeenCalledWith('u1', [1, 2, 5, 6]))
  })
})
