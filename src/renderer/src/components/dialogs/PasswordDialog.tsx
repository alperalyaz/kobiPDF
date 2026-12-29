import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { closeDialog, type DialogSpec } from './dialogStore'
import { DialogButton, Modal } from './Modal'

export function PasswordDialog({ spec }: { spec: Extract<DialogSpec, { type: 'password' }> }): JSX.Element {
  const { t } = useTranslation()
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  const submit = (): void => {
    if (value !== '') closeDialog(value)
  }
  return (
    <Modal
      title={t(`dialogs.password.${spec.kind}Title`)}
      onCancel={() => closeDialog(null)}
      footer={
        <>
          <DialogButton onClick={() => closeDialog(null)}>{t('common.cancel')}</DialogButton>
          <DialogButton variant="primary" disabled={value === ''} onClick={submit}>
            {t(`dialogs.password.${spec.kind}Confirm`)}
          </DialogButton>
        </>
      }
    >
      <label className="flex flex-col gap-2">
        <span className="break-words">{t(`dialogs.password.${spec.kind}Message`, { name: spec.name })}</span>
        <span className="flex items-center rounded border border-chrome-border focus-within:border-brand">
          <input
            autoFocus
            type={shown ? 'text' : 'password'}
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            className="min-w-0 flex-1 bg-transparent px-2 py-1.5 outline-none"
          />
          <button
            type="button"
            title={t(shown ? 'dialogs.password.hide' : 'dialogs.password.show')}
            onClick={() => setShown(!shown)}
            className="px-2 text-ink-muted hover:text-ink"
          >
            {shown ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
        </span>
        {spec.wrong && (
          <span role="alert" className="text-brand">
            {t('dialogs.password.wrong')}
          </span>
        )}
      </label>
    </Modal>
  )
}
