import { useCallback, useEffect, useState } from 'react'
import { DOC_URL_KEY } from './persistence'
import { formatBytes, readStorageReport, STORAGE_DB, STORAGE_STORE } from './storage'
import type { StorageReport } from './storage'

interface StorageDialogProps {
  onClose: () => void
}

/**
 * In-app view of what the editor has persisted. iOS Safari has no devtools
 * without a tethered Mac, so this is the only way to inspect storage there.
 */
export default function StorageDialog({ onClose }: StorageDialogProps) {
  const [report, setReport] = useState<StorageReport | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(() => {
    setLoading(true)
    readStorageReport()
      .then(setReport)
      .catch(() => setReport(null))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Local storage"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="modal-head">
          <h2>Local storage</h2>
          <button onClick={refresh} disabled={loading}>
            Refresh
          </button>
          <button onClick={onClose}>Close</button>
        </header>
        <div className="modal-body">
          {loading && !report && <p>Reading…</p>}
          {report && (
            <>
              <section>
                <h3>
                  localStorage <span className="muted">({report.local.length})</span>
                </h3>
                <p className="muted">
                  Only bookkeeping lives here — project data is far too big for
                  localStorage. <code>{DOC_URL_KEY}</code> points at the active
                  document.
                </p>
                {report.local.length === 0 ? (
                  <p className="muted">Empty.</p>
                ) : (
                  <table className="storage-table">
                    <thead>
                      <tr>
                        <th>Key</th>
                        <th>Value</th>
                        <th>Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.local.map((entry) => (
                        <tr key={entry.key}>
                          <td>
                            <code>{entry.key}</code>
                          </td>
                          <td className="wrap">
                            <code>{entry.value}</code>
                          </td>
                          <td>{formatBytes(entry.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              <section>
                <h3>
                  IndexedDB{' '}
                  <span className="muted">
                    ({report.docs.length}{' '}
                    {report.docs.length === 1 ? 'document' : 'documents'})
                  </span>
                </h3>
                <p className="muted">
                  Database <code>{STORAGE_DB}</code>, store <code>{STORAGE_STORE}</code> —
                  Automerge chunks keyed <code>[documentId, kind, hash]</code>.
                  {report.chunkCount > 0 &&
                    ` ${report.chunkCount} ${
                      report.chunkCount === 1 ? 'chunk' : 'chunks'
                    } total.`}
                </p>
                {report.error && <p className="warn">{report.error}</p>}
                {report.docs.length === 0 ? (
                  <p className="muted">Nothing stored yet.</p>
                ) : (
                  <table className="storage-table">
                    <thead>
                      <tr>
                        <th>Document</th>
                        <th>Chunks</th>
                        <th>Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.docs.map((doc) => (
                        <tr key={doc.documentId}>
                          <td className="wrap">
                            <code>{doc.documentId}</code>
                            {doc.active && <span className="badge">active</span>}
                          </td>
                          <td>
                            {doc.chunks}
                            <span className="muted">
                              {' '}
                              ({doc.snapshots} snap / {doc.incrementals} inc)
                            </span>
                          </td>
                          <td>{formatBytes(doc.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
              {report.otherKeys.length > 0 && (
                <p className="muted">
                  Plus {report.otherKeys.length} repo bookkeeping{' '}
                  {report.otherKeys.length === 1 ? 'row' : 'rows'} (
                  {report.otherKeys.map((entry) => entry.key).join(', ')}).
                </p>
              )}
              {report.usage !== null && (
                <p className="muted">
                  Origin usage {formatBytes(report.usage)}
                  {report.quota !== null && ` of about ${formatBytes(report.quota)}`}.
                </p>
              )}
              <p className="muted">
                On a desktop browser the same data is under DevTools → Application →
                Storage (Chrome) or Storage tab (Safari/Firefox). Use Save to write a
                document out as an <code>.automerge</code> file.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
