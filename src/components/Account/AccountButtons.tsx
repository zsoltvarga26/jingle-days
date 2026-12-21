import { useRef, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { useCloud } from '../../state/useCloud'
import controls from '../../styles/controls.module.css'
import { Modal, type ModalHandle } from '../Modal/Modal'
import { AccountDialog } from './AccountDialog'
import { LeaderboardDialog } from './LeaderboardDialog'
import styles from './Account.module.css'

function TrophyIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <path
        d="M7 3.5h10v4.3a5 5 0 0 1-10 0Z M7 5H4.2a.7.7 0 0 0-.7.8 4.2 4.2 0 0 0 3.8 3.6 M17 5h2.8a.7.7 0 0 1 .7.8 4.2 4.2 0 0 1-3.8 3.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M10.6 12.5h2.8v3.6h-2.8Z M7.8 20.5a4.2 4.2 0 0 1 8.4 0Z" fill="currentColor" />
    </svg>
  )
}

function PersonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0Z" fill="currentColor" />
    </svg>
  )
}

type Open = 'account' | 'panel' | 'leaderboard' | null

/**
 * A fejléc két ikongombja: a ranglista (kupa) és a szerveres mentés (ember). Kijelentkezve az
 * ember gomb a mentés / belépés ablakát nyitja, belépve a fiók ablakát (állapot, kijelentkezés).
 * Ha a mentés nem sikerült vagy a belépés lejárt, egy kis piros pötty jelzi a gombon.
 */
export function AccountButtons() {
  const { t } = useI18n()
  const { session, status } = useCloud()
  const [open, setOpen] = useState<Open>(null)
  const signedIn = session !== null
  const alert = status === 'error' || status === 'expired'

  const accountLabel = signedIn
    ? t('account.openSignedIn', { name: session.nickname })
    : status === 'expired'
      ? t('account.status.expired')
      : t('account.open')

  return (
    <div className={styles.headerButtons}>
      <button
        type="button"
        className={styles.icon}
        aria-label={t('account.leaderboard')}
        title={t('account.leaderboard')}
        onClick={() => setOpen('leaderboard')}
      >
        <TrophyIcon />
      </button>
      <button
        type="button"
        className={styles.icon}
        aria-label={accountLabel}
        title={accountLabel}
        data-signed-in={signedIn ? '' : undefined}
        onClick={() => setOpen(signedIn ? 'panel' : 'account')}
      >
        <PersonIcon />
        {alert && <span className={styles.dot} aria-hidden="true" />}
      </button>

      {open === 'account' && (
        <AccountDialog
          initialMode={status === 'expired' ? 'login' : 'register'}
          notice={status === 'expired' ? t('account.status.expired') : undefined}
          onClose={() => setOpen(null)}
        />
      )}
      {open === 'panel' && (
        <AccountPanel onLeaderboard={() => setOpen('leaderboard')} onClose={() => setOpen(null)} />
      )}
      {open === 'leaderboard' && <LeaderboardDialog onClose={() => setOpen(null)} />}
    </div>
  )
}

/** Belépve: ki van belépve, sikerült-e a mentés, és innen érhető el a ranglista és a kijelentkezés. */
function AccountPanel({ onLeaderboard, onClose }: { onLeaderboard: () => void; onClose: () => void }) {
  const { t } = useI18n()
  const { session, status, logout } = useCloud()
  const modal = useRef<ModalHandle>(null)
  if (!session) return null

  return (
    <Modal ref={modal} title={t('account.panel.title')} onClose={onClose}>
      <div className={styles.panel}>
        <p className={styles.signedIn}>{t('account.signedIn', { name: session.nickname })}</p>
        <p className={styles.panelStatus} data-status={status} aria-live="polite">
          {t(`account.status.${status === 'off' ? 'synced' : status}`)}
        </p>
        <p className={styles.note}>{t('account.panel.auto')}</p>
        <div className={styles.actions}>
          <button type="button" className={controls.primary} onClick={onLeaderboard}>
            {t('account.leaderboard')}
          </button>
          <button
            type="button"
            className={controls.outline}
            onClick={async () => {
              await logout()
              modal.current?.close()
            }}
          >
            {t('account.logout')}
          </button>
        </div>
      </div>
    </Modal>
  )
}
