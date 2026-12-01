import { useEffect } from 'react'
import { CircleCheck, CircleX, Info, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '../../store/useAppStore'

const INFO_TIMEOUT_MS = 3500

export function NoticeBar(): JSX.Element | null {
  const { t } = useTranslation()
  const notice = useAppStore((s) => s.notice)
  const showNotice = useAppStore((s) => s.showNotice)

  useEffect(() => {
    if (!notice || notice.kind === 'error') return
    const timer = window.setTimeout(() => showNotice(null), INFO_TIMEOUT_MS)
    return () => window.clearTimeout(timer)
  }, [notice, showNotice])

  if (!notice) return null
  const isError = notice.kind === 'error'
  const Icon = isError ? CircleX : notice.kind === 'success' ? CircleCheck : Info
  const colors = isError
    ? 'border-brand/30 bg-brand-soft text-brand-dark'
    : notice.kind === 'success'
      ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800'
      : 'border-chrome-border bg-white text-ink'

  return (
    <div
      role={isError ? 'alert' : 'status'}
      // On the phone the bottom of the page is under the thumb and the tab bar, so notices sit at the top.
      className={`absolute left-1/2 z-50 flex w-max max-w-[min(560px,calc(100vw-24px))] -translate-x-1/2 items-start gap-2 rounded-md border px-3 py-2 shadow-lg ${__ANDROID__ ? 'top-3 text-[14px]' : 'bottom-4 text-[12px]'} ${colors}`}
    >
      <Icon size={16} className="mt-px shrink-0" />
      <span className="flex-1">{t(notice.key, notice.params)}</span>
      <button
        type="button"
        aria-label={t('common.dismiss')}
        onClick={() => showNotice(null)}
        className="rounded p-0.5 hover:bg-black/5"
      >
        <X size={14} />
      </button>
    </div>
  )
}
