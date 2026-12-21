import { useId, useRef, useState, type FormEvent } from 'react'
import { useI18n } from '../../i18n/useI18n'
import type { CloudResult } from '../../lib/cloud'
import { useCloud } from '../../state/useCloud'
import controls from '../../styles/controls.module.css'
import { Modal, type ModalHandle } from '../Modal/Modal'
import styles from './Account.module.css'
import { PIN_LENGTH, PinInput } from './PinInput'

export type AccountMode = 'register' | 'login'

const NICKNAME_MIN = 3
const NICKNAME_MAX = 16

/**
 * Szerveres mentés: új mentés (regisztráció) vagy belépés becenévvel és 4 jegyű PIN-nel.
 * Sikeres művelet után bezárul; a hibát szövegben írja ki. Belépésnél nem árulja el, hogy a
 * becenév vagy a PIN volt-e rossz.
 */
export function AccountDialog({
  initialMode,
  notice,
  onClose,
}: {
  initialMode: AccountMode
  /** Az ablak tetején kiemelt üzenet (pl. lejárt belépés). */
  notice?: string
  onClose: () => void
}) {
  const { t, tn } = useI18n()
  const cloud = useCloud()
  const modal = useRef<ModalHandle>(null)
  const [mode, setMode] = useState<AccountMode>(initialMode)
  const [nickname, setNickname] = useState('')
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const nicknameId = useId()
  const nicknameHintId = useId()
  const pinId = useId()
  const pinHintId = useId()

  const message = (result: Extract<CloudResult<unknown>, { ok: false }>) =>
    result.error === 'locked'
      ? tn('account.error.locked', Math.max(1, Math.ceil((result.retryAfter ?? 60) / 60)))
      : t(`account.error.${result.error}`)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const name = nickname.trim()
    const length = Array.from(name).length
    if (length < NICKNAME_MIN || length > NICKNAME_MAX) return setError(t('account.error.nickname'))
    if (pin.length !== PIN_LENGTH) return setError(t('account.error.pin'))

    setBusy(true)
    setError('')
    const result = await cloud[mode](name, pin)
    setBusy(false)
    if (result.ok) {
      modal.current?.close()
      return
    }
    setError(message(result))
    if (result.error === 'unauthorized') setPin('')
  }

  const switchMode = () => {
    setMode(mode === 'register' ? 'login' : 'register')
    setError('')
  }

  return (
    <Modal ref={modal} title={t(`account.dialog.${mode}`)} onClose={onClose}>
      <form className={styles.form} onSubmit={submit} noValidate>
        {notice && <p className={styles.notice}>{notice}</p>}
        {mode === 'register' && <p className={styles.note}>{t('account.privacy')}</p>}

        <label className={styles.label} htmlFor={nicknameId}>
          {t('account.nickname')}
        </label>
        <input
          id={nicknameId}
          className={styles.input}
          type="text"
          value={nickname}
          maxLength={NICKNAME_MAX}
          autoComplete="username"
          autoCapitalize="off"
          spellCheck={false}
          aria-describedby={nicknameHintId}
          onChange={(event) => setNickname(event.target.value)}
        />
        <span id={nicknameHintId} className={styles.hint}>
          {t('account.nicknameHint')}
        </span>

        <label className={styles.label} htmlFor={pinId}>
          {t('account.pin')}
        </label>
        <PinInput
          id={pinId}
          value={pin}
          onChange={setPin}
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          describedBy={pinHintId}
        />
        <span id={pinHintId} className={styles.hint}>
          {t('account.pinWarning')}
        </span>

        <p className={styles.error} role="alert">
          {error}
        </p>

        <div className={styles.actions}>
          <button type="submit" className={controls.primary} disabled={busy} aria-busy={busy}>
            {busy ? t('account.working') : t(`account.submit.${mode}`)}
          </button>
          <button type="button" className={controls.quiet} onClick={switchMode}>
            {t(mode === 'register' ? 'account.switch.toLogin' : 'account.switch.toRegister')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
