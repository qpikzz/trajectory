import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  type ChangeEvent,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react'
import { useI18n } from '../../i18n/useI18n'
import { cn } from '../../lib/cn'
import { CODE_LENGTH, type CodeCells } from './code-cells'

export interface CodeInputHandle {
  focus: () => void
}

interface CodeInputProps {
  value: CodeCells
  onChange: (next: CodeCells) => void
  label: string
  disabled?: boolean
  invalid?: boolean
  describedBy?: string
  autoFocus?: boolean
}

export const CodeInput = forwardRef<CodeInputHandle, CodeInputProps>(
  function CodeInput(
    { value, onChange, label, disabled, invalid, describedBy, autoFocus },
    ref,
  ) {
    const { t } = useI18n()
    const baseId = useId()
    const cells = useRef<Array<HTMLInputElement | null>>([])

    useImperativeHandle(ref, () => ({
      focus: () => cells.current[0]?.focus(),
    }), [])

    useEffect(() => {
      if (autoFocus) cells.current[0]?.focus()
    }, [autoFocus])

    function focusCell(index: number) {
      cells.current[Math.min(Math.max(index, 0), CODE_LENGTH - 1)]?.focus()
    }

    function fill(start: number, digits: string) {
      const next = Array.from({ length: CODE_LENGTH }, (_, index) => value[index] ?? '')
      for (let offset = 0; offset < digits.length && start + offset < CODE_LENGTH; offset += 1) {
        next[start + offset] = digits[offset]!
      }
      onChange(next)
      focusCell(start + digits.length)
    }

    function write(index: number, raw: string) {
      const digits = raw.replace(/\D/g, '')
      if (!digits) {
        const next = [...value]
        next[index] = ''
        onChange(next)
        return
      }
      // Autofill and paste can deliver the whole code into a single cell.
      fill(digits.length > 1 && digits.length >= CODE_LENGTH ? 0 : index, digits)
    }

    function handleChange(index: number, event: ChangeEvent<HTMLInputElement>) {
      write(index, event.target.value)
    }

    function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
      const digits = event.clipboardData.getData('text').replace(/\D/g, '')
      if (!digits) return
      event.preventDefault()
      fill(digits.length >= CODE_LENGTH ? 0 : index, digits)
    }

    function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
      if (event.key === 'Backspace') {
        event.preventDefault()
        const next = [...value]
        if (next[index]) {
          next[index] = ''
          onChange(next)
          return
        }
        if (index > 0) {
          next[index - 1] = ''
          onChange(next)
          focusCell(index - 1)
        }
        return
      }
      if (event.key === 'Delete') {
        event.preventDefault()
        const next = [...value]
        next[index] = ''
        onChange(next)
        return
      }
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        focusCell(index - 1)
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault()
        focusCell(index + 1)
      }
    }

    return (
      <div className="flex flex-col gap-2">
        <label htmlFor={`${baseId}-0`} className="type-body-sm font-medium text-ink">
          {label}
        </label>
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: CODE_LENGTH }, (_, index) => (
            <input
              key={index}
              ref={(element) => {
                cells.current[index] = element
              }}
              id={`${baseId}-${index}`}
              value={value[index] ?? ''}
              onChange={(event) => handleChange(index, event)}
              onPaste={(event) => handlePaste(index, event)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onFocus={(event) => event.target.select()}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete={index === 0 ? 'one-time-code' : 'off'}
              aria-label={index === 0 ? undefined : t('auth.code.digit', { index: index + 1 })}
              aria-invalid={invalid ? true : undefined}
              aria-describedby={describedBy || undefined}
              disabled={disabled}
              className={cn(
                'h-14 w-11 rounded-md border bg-surface text-center type-h3 text-ink focus-ring sm:w-12',
                invalid ? 'border-error' : 'border-border',
                disabled ? 'opacity-45' : undefined,
              )}
            />
          ))}
        </div>
      </div>
    )
  },
)
