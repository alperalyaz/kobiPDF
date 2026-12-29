import { useSearchStore } from '../../search/useSearchStore'
import { useAppStore, type PageSize } from '../../store/useAppStore'

/** Search results on one page: every match yellow, the picked one orange with an outline. */
export function SearchMarks({ pageIndex, size, zoom }: { pageIndex: number; size: PageSize; zoom: number }): JSX.Element | null {
  const open = useAppStore((s) => s.sidebarOpen && s.sidebarPanel === 'search')
  const tabId = useAppStore((s) => s.activeDocumentId)
  const bytes = useAppStore((s) => s.document?.bytes)
  const hits = useSearchStore((s) => s.hits)
  const current = useSearchStore((s) => s.hits[s.current]?.id)
  if (!open) return null
  const here = hits.filter((h) => h.pageIndex === pageIndex && h.tabId === tabId && h.bytes === bytes)
  if (here.length === 0) return null
  const pad = 1
  return (
    <svg
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${size.baseWidth} ${size.baseHeight}`}
      preserveAspectRatio="none"
      style={{ zIndex: 12, mixBlendMode: 'multiply' }}
      data-search-marks
    >
      {here.flatMap((h) =>
        h.rects.map((r, i) => (
          <rect
            key={`${h.id}-${i}`}
            data-current={h.id === current || undefined}
            x={r.x - pad}
            y={r.y - pad}
            width={r.width + pad * 2}
            height={r.height + pad * 2}
            rx={1}
            fill={h.id === current ? '#ff9a3d' : '#ffe45c'}
            fillOpacity={h.id === current ? 0.5 : 0.45}
            stroke={h.id === current ? '#c2410c' : 'none'}
            strokeWidth={1.2 / zoom}
          />
        ))
      )}
    </svg>
  )
}
