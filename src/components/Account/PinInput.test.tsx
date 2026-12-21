import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, test } from 'vitest'
import { PinInput } from './PinInput'

function Harness() {
  const [pin, setPin] = useState('')
  return (
    <>
      <label htmlFor="pin">PIN</label>
      <PinInput id="pin" value={pin} onChange={setPin} autoComplete="current-password" />
    </>
  )
}

const boxes = (container: HTMLElement) =>
  [...container.querySelectorAll('[aria-hidden="true"]')].filter((el) => el.tagName === 'SPAN')

describe('PinInput', () => {
  test('négy doboz; a beírt számjegyek pöttyként, sorban töltik ki őket', () => {
    const { container } = render(<Harness />)
    const input = screen.getByLabelText('PIN')
    expect(boxes(container)).toHaveLength(4)
    expect(boxes(container).filter((box) => box.hasAttribute('data-filled'))).toHaveLength(0)

    fireEvent.change(input, { target: { value: '04' } })
    const filled = boxes(container).filter((box) => box.hasAttribute('data-filled'))
    expect(filled).toHaveLength(2)
    expect(filled.map((box) => box.textContent)).toEqual(['•', '•'])
    // A számjegyek nem látszanak, csak a mező értékében vannak meg.
    expect(container.textContent).not.toMatch(/\d/)
    expect(input).toHaveValue('04')
  })

  test('csak számjegyet fogad el, legfeljebb négyet (beillesztésnél is)', () => {
    render(<Harness />)
    const input = screen.getByLabelText('PIN')
    fireEvent.change(input, { target: { value: '1a2 3-456' } })
    expect(input).toHaveValue('1234')
  })

  test('fókuszban a soron következő doboz aktív; az utolsó után is a negyedik marad', () => {
    const { container } = render(<Harness />)
    const input = screen.getByLabelText('PIN')
    const active = () => boxes(container).findIndex((box) => box.hasAttribute('data-active'))
    expect(active()).toBe(-1)

    fireEvent.focus(input)
    expect(active()).toBe(0)
    fireEvent.change(input, { target: { value: '12' } })
    expect(active()).toBe(2)
    fireEvent.change(input, { target: { value: '1234' } })
    expect(active()).toBe(3)

    fireEvent.blur(input)
    expect(active()).toBe(-1)
  })

  test('számbillentyűzetet kér, és a jelszókezelő is kitöltheti', () => {
    render(<Harness />)
    const input = screen.getByLabelText('PIN')
    expect(input).toHaveAttribute('type', 'password')
    expect(input).toHaveAttribute('inputmode', 'numeric')
    expect(input).toHaveAttribute('autocomplete', 'current-password')
    expect(input).toHaveAttribute('maxlength', '4')
  })
})
