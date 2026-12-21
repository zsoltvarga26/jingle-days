import type { ReactNode, Ref } from 'react'
import { useI18n } from '../../i18n/useI18n'
import { AccountButtons } from '../Account/AccountButtons'
import { LanguageSwitch } from '../LanguageSwitch/LanguageSwitch'
import { SoundControls } from '../SoundControls/SoundControls'
import { ThemeSwitch } from '../ThemeSwitch/ThemeSwitch'
import styles from './Header.module.css'

/**
 * Egysoros fejléc: balra a cím és a bevezető mondat, jobbra a gyerekek (visszaszámláló),
 * majd a hangkapcsolók, a nyelvváltó és a témaváltó, végül a ranglista és a szerveres mentés
 * gombja. Keskeny kijelzőn középre igazítva törik több sorba. A `ref` a magasság méréséhez kell.
 */
export function Header({ children, ref }: { children?: ReactNode; ref?: Ref<HTMLElement> }) {
  const { t } = useI18n()
  return (
    <header ref={ref} className={styles.header}>
      <div className={styles.brand}>
        <h1 className={styles.title}>{t('header.title')}</h1>
        <p className={styles.lead}>{t('header.taglineShort')}</p>
      </div>
      <div className={styles.spacer} />
      {children && <div className={styles.extra}>{children}</div>}
      <div className={styles.tools}>
        <SoundControls />
        <div className={styles.pair}>
          <LanguageSwitch />
          <ThemeSwitch />
        </div>
        <AccountButtons />
      </div>
    </header>
  )
}
