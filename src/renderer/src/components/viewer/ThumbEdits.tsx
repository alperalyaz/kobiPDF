import { memo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useFontsVersion } from '../../editing/fonts'
import { objectBox } from '../../editing/layout'
import { coverAreas, isErasure } from '../../editing/types'
import type { PageSize } from '../../store/useAppStore'
import { useEditStore } from '../../store/useEditStore'
import { BoxObjectContent, boxStyle, InkShape, MarkupShape } from './ObjectViews'

/** Unsaved edits drawn over a page thumbnail. Read-only, laid out at full size and shrunk by CSS. */
export const ThumbEdits = memo(function ThumbEdits({
  pageIndex,
  size,
  scale
}: {
  pageIndex: number
  size: PageSize
  scale: number
}): JSX.Element | null {
  const objects = useEditStore(useShallow((s) => s.objects.filter((o) => o.pageIndex === pageIndex)))
  useFontsVersion()
  if (objects.length === 0) return null
  const { baseWidth, baseHeight, rotation } = size
  const drawn = objects.filter((o) => o.kind === 'markup' || o.kind === 'ink')
  const viewBox = `0 0 ${baseWidth} ${baseHeight}`
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" data-thumb-edits>
      <div
        className="absolute"
        style={{
          width: baseWidth,
          height: baseHeight,
          left: (size.width * scale - baseWidth) / 2,
          top: (size.height * scale - baseHeight) / 2,
          transform: `rotate(${rotation}deg) scale(${scale})`
        }}
      >
        <svg className="absolute inset-0 size-full" viewBox={viewBox} style={{ mixBlendMode: 'multiply' }}>
          {drawn.map((o) => (o.kind === 'ink' && o.marker ? <InkShape key={o.id} obj={o} /> : null))}
        </svg>
        <svg className="absolute inset-0 size-full" viewBox={viewBox}>
          {drawn.map((o) =>
            o.kind === 'markup' ? (
              <MarkupShape key={o.id} obj={o} />
            ) : o.kind === 'ink' && !o.marker ? (
              <InkShape key={o.id} obj={o} />
            ) : null
          )}
        </svg>
        {objects.map((o) =>
          o.kind === 'text' && o.cover
            ? coverAreas(o.cover).map((area, i) => (
                <div
                  key={`cover-${o.id}-${i}`}
                  className="absolute"
                  style={{ left: area.x, top: area.y, width: area.width, height: area.height, background: o.cover?.color }}
                />
              ))
            : null
        )}
        {objects.map((o) =>
          o.kind === 'markup' || o.kind === 'ink' || isErasure(o) ? null : (
            <div key={o.id} style={boxStyle(objectBox(o), 1)}>
              <BoxObjectContent obj={o} zoom={1} pageRotation={rotation} />
            </div>
          )
        )}
      </div>
    </div>
  )
})
