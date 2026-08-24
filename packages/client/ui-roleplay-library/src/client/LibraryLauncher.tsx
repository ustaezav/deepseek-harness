/**
 * The sidebar entry that opens the library. Its only job is the store's open
 * action; the page decides everything else, including reading the records.
 */
import clsx from 'clsx'
import { Button, IconUserOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { LibraryLauncherProps } from './slots.ts'
import css from './LibraryLauncher.module.css'

/** Render the library entry beside Settings at the sidebar foot. */
export function LibraryLauncher({ wide, actions, t }: LibraryLauncherProps) {
  return (
    <Button
      className={clsx(css.launcher, !wide && css.rail)}
      size="sm"
      aria-label={t('entry.open')}
      onClick={() => { actions.open() }}
    >
      {wide ? t('entry.open') : <IconUserOutline16 />}
    </Button>
  )
}
