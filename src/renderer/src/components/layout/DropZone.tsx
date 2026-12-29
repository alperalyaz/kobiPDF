import { useEffect, useState } from 'react'
import { FileDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { isDialogOpen } from '../dialogs/dialogStore'
import { insertImageFile } from '../../editing/imageOps'
import { openDropped } from '../../services/fileService'
import { useAppStore } from '../../store/useAppStore'

const isPicture = (file: File): boolean => /^image\//.test(file.type)

/** Opens PDFs dropped anywhere on the window; a dropped picture goes onto the page. */
export function DropZone(): JSX.Element | null {
  const { t } = useTranslation()
  const [over, setOver] = useState(false)

  useEffect(() => {
    // Dragging something that is already in the window (a thumbnail, a picture) is not a file drop.
    let internal = false
    let leaveTimer = 0
    const carriesFiles = (e: DragEvent): boolean => !internal && (e.dataTransfer?.types.includes('Files') ?? false)
    const ready = (): boolean => {
      const { busy, loading } = useAppStore.getState()
      return !isDialogOpen() && busy === null && !loading
    }
    const onStart = (): void => void (internal = true)
    const onEnd = (): void => void (internal = false)
    const onOver = (e: DragEvent): void => {
      if (!carriesFiles(e) || !e.dataTransfer) return
      e.preventDefault()
      e.dataTransfer.dropEffect = ready() ? 'copy' : 'none'
      setOver(ready())
      // dragover repeats while the pointer is inside; when it stops, the files have left.
      window.clearTimeout(leaveTimer)
      leaveTimer = window.setTimeout(() => setOver(false), 250)
    }
    const onDrop = (e: DragEvent): void => {
      if (!carriesFiles(e)) return
      e.preventDefault()
      window.clearTimeout(leaveTimer)
      setOver(false)
      if (!ready()) return
      const files = [...(e.dataTransfer?.files ?? [])]
      const pictures = files.filter(isPicture)
      const others = files.filter((file) => !isPicture(file))
      const point = { clientX: e.clientX, clientY: e.clientY }
      void (async () => {
        if (others.length > 0) await openDropped(others)
        else if (!useAppStore.getState().document) {
          useAppStore.getState().showNotice({ kind: 'info', key: 'drop.pictureNeedsDocument' })
        } else for (const picture of pictures) await insertImageFile(picture, point)
      })()
    }
    window.addEventListener('dragstart', onStart, true)
    window.addEventListener('dragend', onEnd, true)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.clearTimeout(leaveTimer)
      window.removeEventListener('dragstart', onStart, true)
      window.removeEventListener('dragend', onEnd, true)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])

  if (!over) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[940] flex items-center justify-center bg-brand/10 p-6">
      <div className="flex items-center gap-3 rounded-lg border-2 border-dashed border-brand bg-white px-8 py-6 text-[14px] font-semibold text-ink shadow-xl">
        <FileDown size={26} className="text-brand" />
        {t('drop.hint')}
      </div>
    </div>
  )
}
