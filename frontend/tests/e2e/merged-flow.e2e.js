import { test, expect } from '@playwright/test'
import { installGradingFixture } from './grading-fixture.mjs'

const base = '/courses/1/exams/midterm-2'

test('exam shortcuts only apply the visible question and cannot skip Submission', async ({ page }) => {
  const state = await installGradingFixture(page)
  const href = `${base}/grade?q=Q2&student=111`
  await page.goto(href)
  await expect(page.getByRole('button', { name: /Correct Q2/ })).toBeEnabled()
  await page.keyboard.press('j')
  await page.keyboard.press('1')
  await expect.poll(() => state.decisions['111'].Q2?.version).toBe(1)
  for (const key of ['n', 'p', 'ArrowLeft', 'ArrowRight']) await page.keyboard.press(key)
  await expect(page).toHaveURL(href)
  await expect(page.getByRole('heading', { name: 'Alice Adams', exact: true })).toBeVisible()
  expect(state.mutations.filter((m) => m.path.endsWith('/decision')).every((m) => m.path.includes('/questions/Q2/'))).toBe(true)
  await page.getByRole('button', { name: 'Shortcuts', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Keyboard shortcuts' })).not.toContainText('Next student')
  await expect(page.getByRole('link', { name: 'Report PDF' })).toBeVisible()
})

test('whole assignment keeps question shortcuts and ignores typing feedback', async ({ page }) => {
  const state = await installGradingFixture(page, { kind: 'homework' })
  await page.goto(`${base}/grade?student=111`)
  await expect(page.getByRole('button', { name: /Correct Q1/ })).toBeEnabled()
  await page.keyboard.press('j')
  await page.keyboard.press('1')
  await expect.poll(() => state.decisions['111'].Q2?.version).toBe(1)
  const q2 = page.getByRole('region', { name: 'Q2 · Functions', exact: true })
  await q2.getByRole('button', { name: 'Comment to student', exact: true }).click()
  await q2.getByLabel('Comment to student', { exact: true }).fill('1 j n p')
  await expect(page.getByRole('button', { name: /Correct Q2/ })).toHaveAttribute('aria-pressed', 'true')
  expect(state.decisions['111'].Q3).toBeUndefined()
})

for (const kind of ['exam', 'quiz']) {
  test(`${kind} keeps main's section filter through grading and submission`, async ({ page }) => {
    const state = await installGradingFixture(page, { kind })
    state.students[0].section = '0101'
    state.students[1].section = '0102'
    const students = `${base}/grading-queue/${kind === 'exam' ? 'Q2/students' : 'students'}`
    await page.goto(students)
    await page.getByLabel('Section', { exact: true }).selectOption('0102')
    await expect(page.getByRole('link', { name: 'Alice Adams', exact: true })).toHaveCount(0)
    await page.getByRole('link', { name: 'Bob Brown', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Bob Brown', exact: true })).toBeVisible()
    for (const qid of kind === 'exam' ? ['Q2'] : ['Q1', 'Q2', 'Q3']) await page.getByRole('button', { name: new RegExp(`Correct ${qid}`) }).click()
    await page.getByRole('button', { name: 'Submission', exact: true }).click()
    await expect(page).toHaveURL(`${students}?section=0102&submitted=222`)
    await expect(page.getByLabel('Section', { exact: true })).toHaveValue('0102')
    await expect(page.getByRole('link', { name: 'Alice Adams', exact: true })).toHaveCount(0)
  })
}
