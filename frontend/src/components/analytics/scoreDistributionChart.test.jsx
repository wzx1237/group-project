// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ScoreDistributionChart } from './scoreDistributionChart'

afterEach(cleanup)

// recharts ResponsiveContainer needs mock dimensions in jsdom
vi.mock('recharts', async () => {
  const actual = await vi.importActual('recharts')
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => <div data-testid="responsive-container">{children}</div>,
  }
})

describe('ScoreDistributionChart', () => {
  it('renders score distribution heading and empty message when no buckets', () => {
    render(<ScoreDistributionChart distribution={{ buckets: [] }} fullyGraded={0} totalPoints={20} />)
    expect(screen.getByRole('heading', { name: /score distribution/i })).toBeTruthy()
    expect(screen.getByText(/the chart appears once a submission is fully graded/i)).toBeTruthy()
  })

  it('renders screen reader table enclosed in visually hidden container', () => {
    const distribution = {
      buckets: [
        { label: '14-15', count: 1 },
        { label: '16-17', count: 1 },
        { label: '18-19', count: 3 },
      ],
    }
    const { container } = render(
      <ScoreDistributionChart distribution={distribution} fullyGraded={5} totalPoints={20} />,
    )

    expect(screen.getByRole('heading', { name: /score distribution/i })).toBeTruthy()
    const table = screen.getByRole('table')
    expect(table).toBeTruthy()

    // Table should be wrapped in an srOnly container so it does not visually overlap
    const srOnlyWrapper = container.querySelector('div[class*="srOnly"]')
    expect(srOnlyWrapper).toBeTruthy()
    expect(srOnlyWrapper.contains(table)).toBe(true)

    // The caption should also have the srOnly class
    const caption = table.querySelector('caption')
    expect(caption).toBeTruthy()
    expect(caption.className).toMatch(/srOnly/)
    expect(caption.textContent).toBe('Students per total score')

    // Table rows should match bucket data
    expect(screen.getByText('14-15')).toBeTruthy()
    expect(screen.getByText('18-19')).toBeTruthy()
  })
})
