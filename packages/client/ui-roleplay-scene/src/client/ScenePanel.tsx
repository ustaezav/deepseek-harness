/**
 * The scene panel: one view tab showing what the session's roleplay currently
 * holds — who is present, where, wearing what — grouped by the entry kind the
 * model itself chose.
 *
 * Read and write are separate paths. The live scene arrives through
 * `useProjection('scene')`, so a `scene/set` appended by a tool call, another
 * window, or a replayed log shows up here without this package subscribing to
 * anything. The one write is the deliberate re-seed, which goes through the
 * Host Remote that owns the append path.
 */
import { useCallback, useEffect, useState } from 'react'
import { Button, RiskConfirmation } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ScenePanelBodyProps, ScenePanelProps, SceneRow } from './slots.ts'
import css from './ScenePanel.module.css'

/** One rendered group: the entries sharing a `type`, in projection order. */
interface SceneGroup {
  type: string
  rows: SceneRow[]
}

/**
 * Group the folded scene by entry kind.
 *
 * The projection already sorts by `type`, then `name`, then `id`, so grouping
 * is one pass and the rendered order is a property of the log rather than of
 * this component.
 * @param rows - the folded scene, in projection order.
 * @returns one group per distinct kind, in the same order.
 */
export function groupByType(rows: readonly SceneRow[]): SceneGroup[] {
  const groups: SceneGroup[] = []
  for (const row of rows) {
    const last = groups.at(-1)
    if (last !== undefined && last.type === row.type) last.rows.push(row)
    else groups.push({ type: row.type, rows: [row] })
  }
  return groups
}

/**
 * The live entries a re-seed would replace: those the card's opening scene
 * names by the same id. Every other entry survives, which is what the
 * confirmation has to be able to say.
 * @param live - the folded scene.
 * @param opening - the selected card's opening scene.
 * @returns the live entries the write would overwrite, in scene order.
 */
export function overwrittenBy(
  live: readonly SceneRow[],
  opening: readonly SceneRow[],
): SceneRow[] {
  const seeded = new Set(opening.map(entry => entry.id))
  return live.filter(row => seeded.has(row.id))
}

/**
 * The registered view tab: the projection read seat, and nothing else. Split
 * from the panel body so the body is a pure function of its props.
 */
export function SceneView({ useProjection, ...rest }: ScenePanelProps) {
  return <ScenePanel live={useProjection('scene')} {...rest} />
}

/** The panel body: what a person sees, and the one thing they may change. */
export function ScenePanel({ live, t, openingScene, reseed }: ScenePanelBodyProps) {
  const [opening, setOpening] = useState<SceneRow[]>([])
  const [confirming, setConfirming] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    const alive = { current: true }
    void (async () => {
      try {
        const entries = await openingScene()
        if (alive.current) setOpening(entries)
      } catch (error) {
        if (alive.current) setFailure(t('failure.load', { message: messageOf(error) }))
      }
    })()
    return () => { alive.current = false }
  }, [openingScene, t])

  const rows = live ?? []
  const overwritten = overwrittenBy(rows, opening)

  const confirm = useCallback(() => {
    setFailure(null)
    void (async () => {
      try {
        await reseed()
        setConfirming(false)
        setAcknowledged(false)
      } catch (error) {
        setFailure(t('failure.reseed', { message: messageOf(error) }))
      }
    })()
  }, [reseed, t])

  return (
    <section className={css.panel} aria-label={t('view.title')}>
      {failure !== null && <p className={css.failure}>{failure}</p>}
      {rows.length === 0
        ? <p className={css.empty}>{t('view.empty')}</p>
        : (
          <>
            <p className={css.summary}>{t('view.summary', { count: String(rows.length) })}</p>
            {groupByType(rows).map(group => (
              <SceneGroupBlock key={group.type} type={group.type} rows={group.rows} />
            ))}
          </>
        )}
      <div className={css.actions}>
        <Button
          variant="outline"
          disabled={opening.length === 0}
          onClick={() => { setConfirming(true) }}
        >
          {t('reseed.action')}
        </Button>
        {opening.length === 0 && <p className={css.hint}>{t('reseed.none')}</p>}
      </div>
      <RiskConfirmation
        open={confirming}
        title={t('reseed.title')}
        description={overwritten.length === 0
          ? t('reseed.fresh', { count: String(opening.length) })
          : t('reseed.overwrite', {
            count: String(overwritten.length),
            names: overwritten.map(row => row.name).join(', '),
          })}
        acknowledgeLabel={t('reseed.acknowledge')}
        cancelLabel={t('reseed.cancel')}
        confirmLabel={t('reseed.confirm')}
        acknowledged={acknowledged}
        onAcknowledgedChange={setAcknowledged}
        onCancel={() => { setConfirming(false); setAcknowledged(false) }}
        onConfirm={confirm}
      />
    </section>
  )
}

/** One kind of subject and the entries tracked under it. */
function SceneGroupBlock({ type, rows }: { type: string; rows: readonly SceneRow[] }) {
  return (
    <div className={css.group}>
      <p className={css.groupHead}>{type}</p>
      <ul className={css.rows}>
        {rows.map(row => (
          <li className={css.row} key={row.id}>
            <p className={css.name}>{row.name}</p>
            <p className={css.description}>{row.description}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The message a failed Host call should show. A wire failure carries the
 * Host's own text, which is more useful than anything this package could say.
 * @param error - the rejection value.
 * @returns its message.
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
