'use client'

import { useEffect, useRef } from 'react'

// Input types someone types into. A focused checkbox, radio or button doesn't take letters, so shortcuts still work.
const TEXT_INPUTS = new Set(['text', 'search', 'email', 'number', 'tel', 'url', 'password', 'date', 'time', 'datetime-local', 'month', 'week'])

// True when a key press belongs to something else: a text field or menu, an open dialog, the browser or the
// operating system (any modifier key), or text being composed with an input method (Chinese, accents, ...).
export function shouldIgnoreHotkey(event) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return true
  if (event.metaKey || event.ctrlKey || event.altKey) return true
  const el = event.target instanceof Element ? event.target : null
  if (el) {
    if (el.isContentEditable || el.closest('[contenteditable=""], [contenteditable="true"]')) return true
    if (el.closest('textarea, select, [role="textbox"], [role="combobox"], [role="listbox"], [role="menu"]')) return true
    if (el.tagName === 'INPUT' && TEXT_INPUTS.has((el.getAttribute('type') || 'text').toLowerCase())) return true
  }
  // While a dialog is open its keys mean something else, wherever focus happens to be.
  return Boolean(document.querySelector('dialog[open], [aria-modal="true"]'))
}

// Calls `handlers[key]` for a bare key press (`event.key`, letters lowercased, e.g. 'j', '1', '?'), unless
// shouldIgnoreHotkey says it isn't ours. Handlers are read on every press, so they can close over fresh state.
export function useHotkeys(handlers, enabled = true) {
  const latest = useRef(handlers)
  useEffect(() => {
    latest.current = handlers
  })

  useEffect(() => {
    if (!enabled) return
    function handleKey(event) {
      if (event.repeat && !/^[jknp]$/i.test(event.key)) return // holding a digit shouldn't flip a criterion on and off
      if (shouldIgnoreHotkey(event)) return
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      const handler = latest.current[key]
      if (!handler) return
      event.preventDefault()
      handler(event)
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [enabled])
}
