import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, Highlighter, LoaderCircle, Replace, Search, SlidersHorizontal, StickyNote, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { closeSearch, highlightHits, runSearch, showHit, stepHit } from '../../search/search'
import { replaceAll, replaceCurrent } from '../../search/replace'
import type { SearchMode } from '../../search/match'
import { useSearchStore, type SearchHit, type SearchOptions } from '../../search/useSearchStore'
import { isBusy } from '../../services/busy'
import { useAppStore } from '../../store/useAppStore'
import { useEditStore } from '../../store/useEditStore'

const TYPING_DELAY_MS = 220
const EDIT_DELAY_MS = 400
/** Rows added to the list at a time; thousands of rows at once would make typing slow. */
const ROWS = 200

const HISTORY_KEY = 'kobipdf.searchHistory'
const HISTORY_SIZE = 12

function readHistory(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]')
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

type Toggle = Exclude<keyof SearchOptions, 'mode'>
const TOGGLES: { id: Toggle; hint?: boolean }[] = [
  { id: 'allTabs' },
  { id: 'matchCase' },
  { id: 'wholeWord' },
  { id: 'exactLetters', hint: true },
  { id: 'notes' }
]
const MODES: SearchMode[] = ['phrase', 'all', 'any']

const setOptions = (patch: Partial<SearchOptions>): void =>
  useSearchStore.setState((s) => ({ options: { ...s.options, ...patch } }))

function ReplaceRow({ busy }: { busy: boolean }): JSX.Element {
  const { t } = useTranslation()
  const { query, replacement, keepCase, hits, current } = useSearchStore()
  const tabId = useAppStore((s) => s.activeDocumentId)
  const here = hits.some((h) => h.tabId === tabId)
  const button =
    'rounded border border-chrome-border bg-white px-2 py-1 text-[12px] font-medium text-ink hover:bg-chrome disabled:opacity-40'
  return (
    <div className="flex flex-col gap-1.5" data-replace>
      <input
        value={replacement}
        spellCheck={false}
        placeholder={t('search.replaceWith')}
        aria-label={t('search.replaceWith')}
        onChange={(e) => useSearchStore.setState({ replacement: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || busy) return
          e.preventDefault()
          void replaceCurrent(replacement, keepCase)
        }}
        className="h-8 rounded border border-chrome-border bg-white px-2 text-[13px] outline-none focus:border-brand"
      />
      <div className="flex gap-1.5">
        <button type="button" disabled={busy || current < 0} onClick={() => void replaceCurrent(replacement, keepCase)} className={button}>
          {t('search.replaceOne')}
        </button>
        <button
          type="button"
          disabled={busy || !here || query.trim() === ''}
          onClick={() => void replaceAll(replacement, keepCase)}
          className={`${button} flex-1`}
        >
          {t(replacement === '' ? 'search.deleteAll' : 'search.replaceAll')}
        </button>
      </div>
      <label className="flex items-start gap-2 px-1 text-[12px]">
        <input
          type="checkbox"
          checked={keepCase}
          onChange={(e) => useSearchStore.setState({ keepCase: e.target.checked })}
          className="mt-0.5 accent-brand"
        />
        <span>{t('search.keepCase')}</span>
      </label>
    </div>
  )
}

function Row({ hit, active, onPick }: { hit: SearchHit; active: boolean; onPick: () => void }): JSX.Element {
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <button
      ref={ref}
      type="button"
      data-hit={hit.id}
      aria-current={active}
      onClick={onPick}
      className={`block w-full border-l-2 px-3 py-1.5 text-left text-[12px] leading-snug ${active ? 'border-brand bg-brand-soft' : 'border-transparent hover:bg-white'}`}
    >
      <span className="line-clamp-2 break-words text-ink-muted">
        {hit.kind === 'note' && <StickyNote size={11} className="mr-1 inline -translate-y-px" />}
        {hit.before}
        <mark className="rounded-sm bg-[#ffe58a] px-px font-semibold text-ink">{hit.match}</mark>
        {hit.after}
      </span>
    </button>
  )
}

function Results(): JSX.Element {
  const { t } = useTranslation()
  const hits = useSearchStore((s) => s.hits)
  const current = useSearchStore((s) => s.current)
  const allTabs = useSearchStore((s) => s.options.allTabs)
  const active = useAppStore((s) => s.document)
  const activeId = useAppStore((s) => s.activeDocumentId)
  const parked = useAppStore((s) => s.parked)
  const [limit, setLimit] = useState(ROWS)
  const query = useSearchStore((s) => s.query)

  useEffect(() => setLimit(ROWS), [query])
  // Stepping past the shown rows brings in more.
  const shown = Math.max(limit, current >= limit ? current + ROWS : 0)

  const nameOf = (tabId: string): string =>
    (tabId === activeId ? active?.name : parked.find((p) => p.id === tabId)?.document.name) ?? ''
  const pageCounts = new Map<string, number>()
  for (const h of hits) {
    const key = `${h.tabId}:${h.pageIndex}`
    pageCounts.set(key, (pageCounts.get(key) ?? 0) + 1)
  }

  const rows: JSX.Element[] = []
  let tab = ''
  let page = -1
  hits.slice(0, shown).forEach((hit, index) => {
    if (hit.tabId !== tab) {
      if (allTabs) {
        rows.push(
          <div
            key={`t${hit.tabId}`}
            className="truncate border-b border-chrome-border bg-white px-3 py-1.5 text-[11px] font-semibold text-ink"
            title={nameOf(hit.tabId)}
          >
            {nameOf(hit.tabId)}
          </div>
        )
      }
      tab = hit.tabId
      page = -1
    }
    if (hit.pageIndex !== page) {
      page = hit.pageIndex
      rows.push(
        <div
          key={`p${hit.tabId}:${page}`}
          className="flex justify-between px-3 pb-0.5 pt-2 text-[11px] font-semibold text-ink-muted"
        >
          <span>{t('search.page', { page: page + 1 })}</span>
          <span className="font-normal">{pageCounts.get(`${tab}:${page}`)}</span>
        </div>
      )
    }
    rows.push(<Row key={hit.id} hit={hit} active={index === current} onPick={() => showHit(index)} />)
  })

  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto pb-3"
      data-search-results
      onScroll={(e) => {
        const el = e.currentTarget
        if (shown < hits.length && el.scrollTop + el.clientHeight > el.scrollHeight - 300) setLimit(shown + ROWS)
      }}
    >
      {rows}
    </div>
  )
}

export function SearchPanel(): JSX.Element {
  const { t } = useTranslation()
  const { query, options, hits, current, status, progress, capped, noText, focusNonce, replacing } = useSearchStore()
  const activeId = useAppStore((s) => s.activeDocumentId)
  const bytes = useAppStore((s) => s.document?.bytes)
  const objects = useEditStore((s) => s.objects)
  const inputRef = useRef<HTMLInputElement>(null)
  const [advanced, setAdvanced] = useState(false)
  const [history, setHistory] = useState(readHistory)
  const seen = useRef<{ query: string; options: SearchOptions } | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [focusNonce])

  // One effect for both causes, so an edit during typing cannot cancel the pending search.
  useEffect(() => {
    const typed = seen.current?.query !== query || seen.current.options !== options
    let timer = 0
    const start = (): void => {
      // Replacing runs its own search; look again once it is done.
      if (isBusy()) {
        timer = window.setTimeout(start, EDIT_DELAY_MS)
        return
      }
      seen.current = { query, options }
      void runSearch(typed)
    }
    timer = window.setTimeout(start, typed ? TYPING_DELAY_MS : EDIT_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [query, options, activeId, bytes, objects])

  const remember = (): void => {
    const text = query.trim()
    if (text === '') return
    const next = [text, ...history.filter((item) => item !== text)].slice(0, HISTORY_SIZE)
    setHistory(next)
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
  }

  const changed = options.matchCase || options.wholeWord || options.exactLetters || !options.notes || options.mode !== 'phrase'
  const markable = hits.some((h) => h.kind === 'page' && h.tabId === activeId)
  const summary =
    query.trim() === ''
      ? t('search.hint')
      : hits.length > 0
        ? `${current >= 0 ? `${current + 1} / ` : ''}${t(capped ? 'search.countCapped' : 'search.count', { count: hits.length })}`
        : status === 'done'
          ? t(noText ? 'search.noText' : 'search.none')
          : t('search.searching')

  const iconButton =
    'flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-white hover:text-ink disabled:opacity-40'

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-search-panel
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        closeSearch()
      }}
    >
      <div className="flex flex-col gap-2 border-b border-chrome-border p-2">
        <div className="flex items-center gap-1 rounded border border-chrome-border bg-white px-2 focus-within:border-brand">
          <Search size={14} className="shrink-0 text-ink-muted" />
          <input
            ref={inputRef}
            value={query}
            list="kobipdf-search-history"
            spellCheck={false}
            placeholder={t('search.placeholder')}
            aria-label={t('tools.search')}
            onChange={(e) => useSearchStore.setState({ query: e.target.value })}
            onBlur={remember}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              remember()
              stepHit(e.shiftKey ? -1 : 1)
            }}
            className="h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none [&::-webkit-calendar-picker-indicator]:hidden!"
          />
          <datalist id="kobipdf-search-history">
            {history.map((item) => (
              <option key={item} value={item} />
            ))}
          </datalist>
          {query !== '' && (
            <button
              type="button"
              title={t('search.clear')}
              onClick={() => {
                useSearchStore.setState({ query: '' })
                inputRef.current?.focus()
              }}
              className="rounded p-0.5 text-ink-muted hover:bg-chrome"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-[11px] text-ink-muted" role="status">
            {status === 'searching' && <LoaderCircle size={12} className="shrink-0 animate-spin text-brand" />}
            <span data-search-summary>{summary}</span>
          </span>
          <button type="button" title={`${t('search.previous')} (Shift+F3)`} disabled={hits.length === 0} onClick={() => stepHit(-1)} className={iconButton}>
            <ChevronUp size={16} />
          </button>
          <button type="button" title={`${t('search.next')} (F3)`} disabled={hits.length === 0} onClick={() => stepHit(1)} className={iconButton}>
            <ChevronDown size={16} />
          </button>
          <button
            type="button"
            title={`${t('tools.replace')} (Ctrl+H)`}
            aria-expanded={replacing}
            onClick={() => useSearchStore.setState({ replacing: !replacing })}
            className={`${iconButton} ${replacing ? 'bg-brand-soft text-brand' : ''}`}
          >
            <Replace size={15} />
          </button>
          <button
            type="button"
            title={t('search.highlightAll')}
            disabled={!markable || status === 'searching'}
            onClick={() => {
              const count = highlightHits()
              useAppStore.getState().showNotice({ kind: 'success', key: 'search.highlighted', params: { count: String(count) } })
            }}
            className={iconButton}
          >
            <Highlighter size={15} />
          </button>
          <button
            type="button"
            title={t('search.options')}
            aria-expanded={advanced}
            onClick={() => setAdvanced(!advanced)}
            className={`${iconButton} ${advanced || changed ? 'bg-brand-soft text-brand' : ''}`}
          >
            <SlidersHorizontal size={15} />
          </button>
        </div>

        {status === 'searching' && progress.total > 0 && (
          <div className="h-0.5 overflow-hidden rounded bg-chrome-border">
            <div className="h-full bg-brand" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
          </div>
        )}

        {replacing && <ReplaceRow busy={status === 'searching'} />}

        {advanced && (
          <div className="flex flex-col gap-1.5 px-1 pb-1 text-[12px]">
            <select
              value={options.mode}
              aria-label={t('search.mode')}
              onChange={(e) => setOptions({ mode: e.target.value as SearchMode })}
              className="h-7 rounded border border-chrome-border bg-white px-1 outline-none focus:border-brand"
            >
              {MODES.map((mode) => (
                <option key={mode} value={mode}>
                  {t(`search.modes.${mode}`)}
                </option>
              ))}
            </select>
            {TOGGLES.map(({ id, hint }) => (
              <label key={id} className="flex items-start gap-2">
                <input
                  type="checkbox"
                  data-option={id}
                  checked={options[id]}
                  onChange={(e) => setOptions({ [id]: e.target.checked })}
                  className="mt-0.5 accent-brand"
                />
                <span>
                  {t(`search.${id}`)}
                  {hint && <span className="block text-[11px] text-ink-muted">{t(`search.${id}Hint`)}</span>}
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
      <Results />
    </div>
  )
}
