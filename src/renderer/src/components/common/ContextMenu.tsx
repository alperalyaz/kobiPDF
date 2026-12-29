import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { create } from 'zustand'

export type MenuItem =
  | {
      labelKey: string
      icon?: LucideIcon
      shortcut?: string
      disabled?: boolean
      danger?: boolean
      run: () => void
    }
  | 'separator'

const useMenuStore = create<{ menu: { x: number; y: number; items: MenuItem[] } | null }>(() => ({ menu: null }))

export function openContextMenu(at: { clientX: number; clientY: number }, items: MenuItem[]): void {
  useMenuStore.setState({ menu: { x: at.clientX, y: at.clientY, items } })
}

const close = (): void => useMenuStore.setState({ menu: null })

export function ContextMenu(): JSX.Element | null {
  const { t } = useTranslation()
  const menu = useMenuStore((s) => s.menu)
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: 0, top: 0 })
  const [active, setActive] = useState(-1)

  useLayoutEffect(() => {
    const el = ref.current
    if (!menu || !el) return
    setActive(-1)
    setPosition({
      left: Math.max(4, Math.min(menu.x, window.innerWidth - el.offsetWidth - 4)),
      top: Math.max(4, Math.min(menu.y, window.innerHeight - el.offsetHeight - 4))
    })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const usable = menu.items.flatMap((item, i) => (item !== 'separator' && !item.disabled ? [i] : []))
    const onPointerDown = (e: PointerEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    // The menu never takes the focus, or a text box would lose its selection before Cut or Copy.
    const onKeyDown = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        setActive((now) => {
          const at = usable.indexOf(now)
          const step = e.key === 'ArrowDown' ? at + 1 : at < 0 ? usable.length - 1 : at - 1
          return usable[(step + usable.length) % usable.length] ?? -1
        })
        return
      }
      const item = menu.items[active]
      close()
      if (e.key === 'Enter' && item && item !== 'separator') item.run()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('wheel', close, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('wheel', close, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    }
  }, [menu, active])

  if (!menu) return null
  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-context-menu
      // Pressing an item must not move the focus or drop the text selection.
      onMouseDown={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      className="no-drag fixed z-[960] min-w-52 rounded-md border border-chrome-border bg-white py-1 text-[12px] text-ink shadow-xl"
      style={position}
    >
      {menu.items.map((item, i) =>
        item === 'separator' ? (
          <div key={i} className="my-1 h-px bg-chrome-border" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            data-menu={item.labelKey}
            disabled={item.disabled}
            onPointerEnter={() => setActive(item.disabled ? -1 : i)}
            onClick={() => {
              close()
              item.run()
            }}
            className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left disabled:opacity-40 ${active === i ? 'bg-chrome' : ''} ${item.danger ? 'text-accent' : ''}`}
          >
            {item.icon ? <item.icon size={14} className="shrink-0" /> : <span className="w-3.5" />}
            <span className="flex-1">{t(item.labelKey)}</span>
            {item.shortcut && <span className="pl-4 text-[11px] text-ink-muted">{item.shortcut}</span>}
          </button>
        )
      )}
    </div>,
    document.body
  )
}
