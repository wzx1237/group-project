import { Keyboard } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { icon } from './icon'
import styles from './shortcutsHelp.module.css'

export const SHORTCUTS = [
  [['J'], 'Next question'],
  [['K'], 'Previous question'],
  [['1', '9'], 'Apply or remove the current question’s criterion'],
]

// The grading page's keyboard shortcuts, opened with its button.
export function ShortcutsHelp({ open, onToggle, multipleQuestions = true }) {
  return (
    <div className={styles.wrap}>
      <Button size="sm" onClick={onToggle} aria-expanded={open} title="Keyboard shortcuts">
        <Keyboard {...icon} />
        Shortcuts
      </Button>
      {open && (
        <div className={styles.panel} role="region" aria-label="Keyboard shortcuts">
          <dl className={styles.list}>
            {SHORTCUTS.filter(([keys]) => multipleQuestions || !['J', 'K'].includes(keys[0])).map(([keys, action]) => (
              <div key={action} className={styles.row}>
                <dt>
                  {keys.length === 2 ? (
                    <>
                      <kbd>{keys[0]}</kbd>–<kbd>{keys[1]}</kbd>
                    </>
                  ) : (
                    <kbd>{keys[0]}</kbd>
                  )}
                </dt>
                <dd>{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  )
}
