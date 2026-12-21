import { useState } from 'react'
import styles from './Account.module.css'

export const PIN_LENGTH = 4

export interface PinInputProps {
  id: string
  value: string
  /** Csak számjegyeket kap, legfeljebb PIN_LENGTH darabot. */
  onChange: (digits: string) => void
  autoComplete: string
  describedBy?: string
}

/**
 * PIN-mező négy külön dobozzal. A dobozok csak rajzok: alattuk egyetlen valódi, átlátszó mező
 * van, így a beillesztés, a jelszókezelő, a képernyőolvasó és a címke ugyanúgy működik, mint
 * egy sima mezőnél. A beírt számjegyek pöttyként látszanak; fókuszban a soron következő doboz
 * kap arany keretet.
 */
export function PinInput({ id, value, onChange, autoComplete, describedBy }: PinInputProps) {
  const [focused, setFocused] = useState(false)
  const active = Math.min(value.length, PIN_LENGTH - 1)

  return (
    <span className={styles.pinField}>
      {Array.from({ length: PIN_LENGTH }, (_, index) => (
        <span
          key={index}
          className={styles.pinBox}
          data-filled={index < value.length ? '' : undefined}
          data-active={focused && index === active ? '' : undefined}
          aria-hidden="true"
        >
          {index < value.length ? '•' : ''}
        </span>
      ))}
      <input
        id={id}
        className={styles.pinInput}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        value={value}
        maxLength={PIN_LENGTH}
        autoComplete={autoComplete}
        aria-describedby={describedBy}
        onFocus={(event) => {
          setFocused(true)
          // A kurzor mindig a végén áll: a dobozok sorban telnek, mint egy PIN-billentyűzeten.
          const end = event.currentTarget.value.length
          event.currentTarget.setSelectionRange(end, end)
        }}
        onBlur={() => setFocused(false)}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
      />
    </span>
  )
}
