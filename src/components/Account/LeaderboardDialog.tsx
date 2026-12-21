import { useEffect, useState } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { fetchLeaderboard, type LeaderboardData } from '../../lib/cloud'
import { useCloud } from '../../state/useCloud'
import { Modal } from '../Modal/Modal'
import styles from './Account.module.css'

type Board = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: LeaderboardData }

/** A szerverre mentett játékosok rangsora pont szerint; a saját sor kiemelve. */
export function LeaderboardDialog({ onClose }: { onClose: () => void }) {
  const { t, tn } = useI18n()
  const { session } = useCloud()
  const nickname = session?.nickname
  const [board, setBoard] = useState<Board>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    void fetchLeaderboard(nickname).then((result) => {
      if (!cancelled) setBoard(result.ok ? { status: 'ready', data: result.data } : { status: 'error' })
    })
    return () => {
      cancelled = true
    }
  }, [nickname])

  const isMe = (name: string) => nickname !== undefined && name.toLowerCase() === nickname.toLowerCase()

  return (
    <Modal title={t('leaderboard.title')} onClose={onClose}>
      <div className={styles.board} aria-busy={board.status === 'loading'}>
        {board.status === 'loading' && <p className={styles.note}>{t('leaderboard.loading')}</p>}
        {board.status === 'error' && <p className={styles.error}>{t('leaderboard.error')}</p>}
        {board.status === 'ready' && board.data.entries.length === 0 && (
          <p className={styles.note}>{t('leaderboard.empty')}</p>
        )}
        {board.status === 'ready' && board.data.entries.length > 0 && (
          <>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{t('leaderboard.rank')}</th>
                  <th scope="col">{t('leaderboard.nickname')}</th>
                  <th scope="col">{t('leaderboard.points')}</th>
                  <th scope="col">{t('leaderboard.ornaments')}</th>
                </tr>
              </thead>
              <tbody>
                {board.data.entries.map((entry) => (
                  <tr
                    key={`${entry.rank}-${entry.nickname}`}
                    className={isMe(entry.nickname) ? styles.me : undefined}
                    aria-current={isMe(entry.nickname) ? 'true' : undefined}
                  >
                    <td>{entry.rank}.</td>
                    <th scope="row">
                      {entry.nickname}
                      {isMe(entry.nickname) && <span className={styles.you}> {t('leaderboard.you')}</span>}
                    </th>
                    <td>{entry.points}</td>
                    <td>{entry.ornaments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className={styles.note}>
              {tn('leaderboard.total', board.data.total)}
              {board.data.me && !board.data.entries.some((entry) => isMe(entry.nickname)) && (
                <> · {t('leaderboard.me', { rank: board.data.me.rank, points: board.data.me.points })}</>
              )}
            </p>
          </>
        )}
        <p className={styles.hint}>{t('leaderboard.hint')}</p>
      </div>
    </Modal>
  )
}
