import { useEffect, useState } from 'react'
import { FileText, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { RecentFile } from '../../../../shared/ipc'
import { openRecent } from '../../services/fileService'

/** Recently opened PDFs. Shows nothing while the list is empty. */
export function RecentFiles({ onOpen }: { onOpen?: () => void }): JSX.Element | null {
  const { t } = useTranslation()
  const [files, setFiles] = useState<RecentFile[]>([])
  const refresh = (): void => void window.api.recentFiles?.().then(setFiles)
  useEffect(refresh, [])
  if (files.length === 0) return onOpen ? <p className="text-ink-muted">{t('recent.empty')}</p> : null
  return (
    <div className="flex min-h-0 w-full flex-col text-left" data-recent>
      <div className="flex items-center justify-between pb-1 text-[11px]">
        <span className="font-semibold text-ink-muted">{t('recent.title')}</span>
        <button
          type="button"
          onClick={() => void window.api.forgetRecent?.().then(refresh)}
          className="rounded px-1.5 py-0.5 text-ink-muted hover:bg-chrome hover:text-ink"
        >
          {t('recent.clear')}
        </button>
      </div>
      <ul className="min-h-0 overflow-y-auto">
        {files.map((file) => (
          <li key={file.path} className="group flex items-center rounded hover:bg-chrome">
            <button
              type="button"
              title={file.path}
              onClick={() => {
                onOpen?.()
                void openRecent(file.path).then(refresh)
              }}
              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
            >
              <FileText size={16} className="shrink-0 text-brand" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[12px] text-ink">{file.name}</span>
                <span className="block truncate text-[11px] text-ink-muted">{file.folder}</span>
              </span>
            </button>
            <button
              type="button"
              title={t('recent.remove')}
              onClick={() => void window.api.forgetRecent?.(file.path).then(refresh)}
              className="mr-1 rounded p-1 text-ink-muted opacity-0 hover:bg-white focus:opacity-100 group-hover:opacity-100"
            >
              <X size={13} />
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
