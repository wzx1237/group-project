import { AlertCircle, X } from 'lucide-react'

// real-time notification banner displayed when rubric is updated mid-session
export function LiveRubricSyncBanner({ latestBroadcast, onDismiss }) {
  if (!latestBroadcast) return null

  const message =
    typeof latestBroadcast === 'string'
      ? latestBroadcast
      : latestBroadcast.summary || 'Rubric updated by another grader'

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '8px 14px',
        margin: '0 0 10px 0',
        borderRadius: '6px',
        background: 'var(--surface-hover)',
        border: '1px solid var(--accent, #3b82f6)',
        color: 'var(--fg)',
        fontSize: '13px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <AlertCircle size={15} style={{ color: 'var(--accent, #3b82f6)' }} />
        <span>{message}</span>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--muted)',
            cursor: 'pointer',
            padding: '2px',
            display: 'flex',
            alignItems: 'center',
          }}
          aria-label="Dismiss rubric update notice"
        >
          <X size={14} />
        </button>
      )}
    </div>
  )
}
