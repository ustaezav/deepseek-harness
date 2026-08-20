/**
 * The shipped `roleplay` preset, read the way the roster reads it. A broken
 * composition file does not fail at load — it lists the preset with a reason
 * and refuses only when a session tries to use it — so the roster is where a
 * typo in this file actually shows up, and eyeballing the YAML does not
 * substitute for reading it.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { load } from 'js-yaml'
import { entryListSchema } from '@deepseek-ai/cordis-plugin-include'
import { describe, expect, it } from 'vitest'
import { COMPOSITION_FILE, scanRoot } from '@deepseek-ai/dsh-agent-presets'

const SHIPPED_ROOT = fileURLToPath(new URL('../config/agent-presets', import.meta.url))

/** The plugin names this composition mounts, in file order. */
async function composedRows(id: string): Promise<string[]> {
  const text = await readFile(join(SHIPPED_ROOT, id, COMPOSITION_FILE), 'utf8')
  // The loader's own YAML dialect, the one that understands `!!js`; a plain
  // parse would reject this file over a value the loader accepts.
  const rows = load(text, { schema: entryListSchema }) as { name?: string }[]
  return rows.map(row => row.name ?? '')
}

describe('the shipped roleplay preset', () => {
  it('is discovered healthy', async () => {
    const preset = (await scanRoot({ path: SHIPPED_ROOT, trust: 'system' }))
      .find(candidate => candidate.id === 'roleplay')

    expect(preset?.broken).toBeUndefined()
    expect(preset?.name).toBe('角色扮演模式')
  })

  it('fixes no card, because which card plays is per session and lives in the log', async () => {
    const text = await readFile(join(SHIPPED_ROOT, 'roleplay', COMPOSITION_FILE), 'utf8')
    const rows = load(text, { schema: entryListSchema }) as { config?: Record<string, unknown> }[]

    // A preset-level `characterId` would fix one card for every session that
    // ever uses this preset, which is the thing the selection service exists
    // to replace.
    expect(rows.some(row => row.config !== undefined && 'characterId' in row.config)).toBe(false)
  })

  it('composes a skill catalog, without which the selection panel offers an empty list', async () => {
    const rows = await composedRows('roleplay')

    // `roleplay-session-config` promotes the selected names into this preset's
    // own layer of the skill registry, so the choice and the catalog it is
    // chosen from have to come from one composition.
    expect(rows).toContain('@deepseek-ai/dsh-skill-filesystem')
    expect(rows).toContain('@deepseek-ai/dsh-tool-skill')
  })

  it('composes the card persona and never dsh-persona, which would collide with it', async () => {
    const rows = await composedRows('roleplay')

    expect(rows).toContain('@deepseek-ai/dsh-roleplay-prompt')
    // Both rows write `deployment:persona`, and the prompt registry rejects a
    // second writer in one layer — the session would fail to start.
    expect(rows).not.toContain('@deepseek-ai/dsh-persona')
  })
})
