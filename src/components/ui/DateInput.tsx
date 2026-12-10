import { useRef, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { cn } from '@/lib/cn'
import { formatDate, isIsoDate, parseDisplayDate } from '@/lib/format'

interface DateInputProps {
  /** ISO "YYYY-MM-DD", or '' when empty. */
  value: string
  /**
   * Called with ISO "YYYY-MM-DD" for a complete valid date, '' when cleared, or the raw text
   * while the date is incomplete/invalid (check with isIsoDate before saving).
   */
  onChange: (value: string) => void
  id?: string
  className?: string
  disabled?: boolean
  'aria-label'?: string
}

const display = (iso: string) => (isIsoDate(iso) ? formatDate(iso) : iso)

/**
 * Typed digits get dashes added as you type: "05122026" → "05-12-2026". Dashes the field added itself (after the day
 * and the month) are re-done on every key, so typing digit by digit works. A date typed with its own separators in
 * other places ("5-12-2026", "5/12/2026") is kept as typed.
 */
function autoFormat(raw: string): string {
  const autoDashesOnly = /^[\d-]*$/.test(raw) && [...raw].every((c, i) => c !== '-' || i === 2 || i === 5)
  if (!autoDashesOnly) return raw.replace(/[/.]/g, '-').replace(/[^\d-]/g, '').slice(0, 10)
  const digits = raw.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 2) return digits
  if (digits.length <= 4) return `${digits.slice(0, 2)}-${digits.slice(2)}`
  return `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}`
}

/**
 * Date field shown and typed as DD-MM-YYYY (the browser's own date field follows the
 * computer's locale, e.g. mm/dd/yyyy). The calendar button opens the native picker.
 */
export default function DateInput({ value, onChange, id, className, disabled, 'aria-label': ariaLabel }: DateInputProps) {
  const picker = useRef<HTMLInputElement>(null)
  const [text, setText] = useState(() => display(value))
  const [shownValue, setShownValue] = useState(value)
  const [touched, setTouched] = useState(false)

  // A new value from outside (picker, form reset, other field) replaces what is shown.
  if (value !== shownValue) {
    setShownValue(value)
    setText(display(value))
  }

  function handleText(raw: string) {
    const next = autoFormat(raw)
    setText(next)
    const iso = next.trim() === '' ? '' : (parseDisplayDate(next) ?? next)
    setShownValue(iso)
    onChange(iso)
  }

  const invalid = touched && text.trim() !== '' && !parseDisplayDate(text)

  return (
    <span className={cn('relative block', !className?.includes('mt-0') && 'mt-1.5')}>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD-MM-YYYY"
        maxLength={10}
        value={text}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        title={invalid ? 'Enter the date as DD-MM-YYYY' : undefined}
        onChange={(e) => handleText(e.target.value)}
        onBlur={() => {
          setTouched(true)
          const iso = parseDisplayDate(text)
          if (iso) setText(formatDate(iso)) // tidy "5-12-2026" → "05-12-2026"
        }}
        className={cn(className, 'mt-0 pr-9 tabular-nums', invalid && 'border-red-400 focus:border-red-500 focus:ring-red-500/20')}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        aria-label="Open calendar"
        onClick={() => {
          const el = picker.current
          if (!el) return
          try {
            el.showPicker()
          } catch {
            el.focus()
          }
        }}
        className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40"
      >
        <CalendarDays className="size-4" />
      </button>
      {/* Hidden native picker: only used for its calendar; the value is ISO either way. A disabled field has no calendar,
          so the browser's date control is not kept while disabled. */}
      {!disabled && (
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={isIsoDate(value) ? value : ''}
          onChange={(e) => {
            setTouched(false)
            onChange(e.target.value)
          }}
          className="pointer-events-none absolute bottom-0 right-0 h-0 w-0 opacity-0"
        />
      )}
    </span>
  )
}
