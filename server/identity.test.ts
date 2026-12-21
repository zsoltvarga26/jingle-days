// @vitest-environment node
import { describe, expect, test } from 'vitest'
import {
  hashPin,
  hashToken,
  isValidPin,
  newToken,
  nicknameKey,
  normalizeNickname,
  verifyPin,
} from './identity'

describe('normalizeNickname', () => {
  test('rendbe teszi a szóközöket, és megtartja az ékezeteket', () => {
    expect(normalizeNickname('  Mázli   Manó ')).toBe('Mázli Manó')
    expect(normalizeNickname('Ödön_2026')).toBe('Ödön_2026')
    expect(normalizeNickname('a.b-c')).toBe('a.b-c')
  })

  test('3–16 karakter között fogad el', () => {
    expect(normalizeNickname('ab')).toBeNull()
    expect(normalizeNickname('abc')).toBe('abc')
    expect(normalizeNickname('a'.repeat(16))).toBe('a'.repeat(16))
    expect(normalizeNickname('a'.repeat(17))).toBeNull()
  })

  test('tiltott karakterre vagy csak írásjelre null', () => {
    for (const raw of ['<script>', 'Mazli!', 'a@b.hu', '...', '---', 'tab\u0000x', 42, null]) {
      expect(normalizeNickname(raw), String(raw)).toBeNull()
    }
  })

  test('a kulcs kisbetűs, így a kis- és nagybetű nem számít', () => {
    expect(nicknameKey('Mázli')).toBe(nicknameKey('mázli'))
    expect(nicknameKey('Mázli Manó')).not.toContain(' ')
  })
})

describe('PIN és token', () => {
  test('csak pontosan 4 számjegy érvényes PIN', () => {
    expect(isValidPin('0420')).toBe(true)
    for (const raw of ['420', '04200', 'abcd', '12 4', 1234, undefined]) {
      expect(isValidPin(raw), String(raw)).toBe(false)
    }
  })

  test('a PIN hash-e sózott: ugyanaz a PIN kétszer másképp tárolódik, de mindkettő ellenőrizhető', async () => {
    const a = await hashPin('1234', 'titok')
    const b = await hashPin('1234', 'titok')
    expect(a.hash).not.toBe(b.hash)
    expect(a.hash).not.toContain('1234')
    expect(await verifyPin('1234', a, 'titok')).toBe(true)
    expect(await verifyPin('1234', b, 'titok')).toBe(true)
    expect(await verifyPin('4321', a, 'titok')).toBe(false)
    // Más szerveroldali titokkal a helyes PIN sem egyezik.
    expect(await verifyPin('1234', a, 'masik')).toBe(false)
  })

  test('a token véletlen, a szerver csak a hash-ét tárolja', () => {
    const token = newToken()
    expect(token).not.toBe(newToken())
    expect(token.length).toBeGreaterThanOrEqual(32)
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken(token)).toBe(hashToken(token))
  })
})
