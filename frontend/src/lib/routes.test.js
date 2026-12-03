import { describe, expect, it } from 'vitest'
import { examEditPath, returnPath } from './routes'

describe('examEditPath', () => {
  it('remembers the page it was opened from', () => {
    expect(examEditPath('8', 'mm', '/courses/8/exams/mm/grade')).toBe('/courses/8/exams/mm/edit?from=%2Fcourses%2F8%2Fexams%2Fmm%2Fgrade')
    expect(examEditPath('8', 'mm')).toBe('/courses/8/exams/mm/edit')
  })
})

describe('returnPath', () => {
  it('goes back to a page inside the app', () => {
    expect(returnPath('/courses/8/exams/mm/upload', '/courses/8')).toBe('/courses/8/exams/mm/upload')
  })

  it.each([null, '', 'https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)'])(
    'falls back to the course page for %j',
    (from) => {
      expect(returnPath(from, '/courses/8')).toBe('/courses/8')
    },
  )
})
