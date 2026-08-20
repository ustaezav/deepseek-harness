/**
 * Labelled form atoms shared by both editors. They exist so each editor is a
 * list of fields rather than a wall of markup, and so every field gets the
 * same label/hint/association treatment without each editor restating it.
 */
import { useId } from 'react'
import { Input } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './Field.module.css'

/**
 * One single-line text field with a label and an optional hint. `listId`
 * associates a caller-rendered `datalist` for suggestion-but-not-restriction
 * fields, where a closed dropdown would be wrong.
 */
export function TextField({ label, value, hint, placeholder, listId, onChange }: {
  label: string
  value: string
  hint?: string
  placeholder?: string
  listId?: string
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{label}</label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        list={listId}
        onChange={(event) => { onChange(event.target.value) }}
      />
      {hint !== undefined && <p className={css.hint}>{hint}</p>}
    </div>
  )
}

/** One multi-line text field with a label and an optional hint. */
export function TextAreaField({ label, value, hint, rows = 4, onChange }: {
  label: string
  value: string
  hint?: string
  rows?: number
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className={css.field}>
      <label className={css.label} htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className={css.textarea}
        rows={rows}
        value={value}
        onChange={(event) => { onChange(event.target.value) }}
      />
      {hint !== undefined && <p className={css.hint}>{hint}</p>}
    </div>
  )
}

/**
 * A comma-separated list edited as one line. The parse drops empty segments
 * and trims each, so trailing commas and stray spaces while typing never
 * become stored values.
 * @param value - the current list.
 * @returns the same list rendered as one editable line.
 */
export function ListField({ label, value, hint, onChange }: {
  label: string
  value: readonly string[]
  hint?: string
  onChange: (value: string[]) => void
}) {
  return (
    <TextField
      label={label}
      value={value.join(', ')}
      {...hint === undefined ? {} : { hint }}
      onChange={(next) => { onChange(splitList(next)) }}
    />
  )
}

/**
 * Split one comma-separated line into stored list values.
 * @param line - the raw edited line.
 * @returns the trimmed, non-empty segments in written order.
 */
export function splitList(line: string): string[] {
  return line.split(',').map(part => part.trim()).filter(part => part.length > 0)
}
