// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useHotkeys } from './hotkeys'

function Page({ onJ, children }) {
  useHotkeys({ j: onJ })
  return children
}

function setup(children) {
  const onJ = vi.fn()
  const view = render(<Page onJ={onJ}>{children}</Page>)
  return { onJ, ...view }
}

afterEach(cleanup)

describe('useHotkeys', () => {
  it('runs on a bare key press with nothing focused', () => {
    const { onJ } = setup(<p>exam</p>)
    fireEvent.keyDown(document.body, { key: 'j' })
    fireEvent.keyDown(document.body, { key: 'J' })
    expect(onJ).toHaveBeenCalledTimes(2)
  })

  it.each([
    ['a textarea', <textarea key="t" data-testid="target" />],
    ['a text input', <input key="t" data-testid="target" />],
    ['a number input', <input key="t" type="number" data-testid="target" />],
    ['a select', <select key="t" data-testid="target"><option>a</option></select>],
    ['a contenteditable', <div key="t" contentEditable suppressContentEditableWarning data-testid="target" />],
  ])('ignores keys typed in %s', (_, field) => {
    const { onJ, getByTestId } = setup(field)
    fireEvent.keyDown(getByTestId('target'), { key: 'j' })
    expect(onJ).not.toHaveBeenCalled()
  })

  it('still runs from a focused checkbox or button', () => {
    const { onJ, getByRole } = setup(
      <>
        <input type="checkbox" aria-label="box" />
        <button type="button">Save</button>
      </>,
    )
    fireEvent.keyDown(getByRole('checkbox'), { key: 'j' })
    fireEvent.keyDown(getByRole('button'), { key: 'j' })
    expect(onJ).toHaveBeenCalledTimes(2)
  })

  it('ignores modified keys and input-method composition', () => {
    const { onJ } = setup(<p>exam</p>)
    for (const modifier of ['metaKey', 'ctrlKey', 'altKey']) fireEvent.keyDown(document.body, { key: 'j', [modifier]: true })
    fireEvent.keyDown(document.body, { key: 'j', isComposing: true })
    fireEvent.keyDown(document.body, { key: 'Process', keyCode: 229 })
    expect(onJ).not.toHaveBeenCalled()
  })

  it('ignores keys while a dialog is open', () => {
    const { onJ } = setup(<div role="dialog" aria-modal="true">Split criterion</div>)
    fireEvent.keyDown(document.body, { key: 'j' })
    expect(onJ).not.toHaveBeenCalled()
  })
})
