/**
 * `roleplayScene` namespace dictionaries: the scene view tab, the grouped
 * entry list, and the re-seed confirmation. Host failure messages (wire error
 * strings) pass through untranslated by policy.
 */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'view.title': '场景',
  'view.summary': '当前场景共 {count} 项。',
  'view.empty': '场景还是空的。角色开口之后，模型会用 scene_set 记录人物、地点和状态。',

  'reseed.action': '重新载入开场场景',
  'reseed.none': '本会话没有选择角色卡，因此没有开场场景可载入。',
  'reseed.title': '重新载入开场场景',
  'reseed.overwrite': '这会用角色卡的开场状态覆盖 {count} 项现有内容：{names}。其余内容保持不变。',
  'reseed.fresh': '角色卡的开场场景共 {count} 项，不会覆盖任何现有内容。',
  'reseed.acknowledge': '我知道被覆盖的内容无法恢复。',
  'reseed.cancel': '取消',
  'reseed.confirm': '覆盖并载入',

  'failure.load': '读取失败：{message}',
  'failure.reseed': '载入失败：{message}',
} as const

/** Every copy key this namespace defines. */
export type RoleplaySceneKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The roleplay scene panel copy. */
    roleplayScene: RoleplaySceneKey
  }
}

/** English dictionary. */
export const en: Record<RoleplaySceneKey, string> = {
  'view.title': 'Scene',
  'view.summary': '{count} entries in the current scene.',
  'view.empty': 'The scene is empty. Once the roleplay starts, the model records who is present and where with scene_set.',

  'reseed.action': 'Re-seed opening scene',
  'reseed.none': 'This session plays no character card, so there is no opening scene to load.',
  'reseed.title': 'Re-seed opening scene',
  'reseed.overwrite': 'This overwrites {count} existing entries with the card\'s opening state: {names}. Every other entry stays.',
  'reseed.fresh': 'The card\'s opening scene has {count} entries and overwrites nothing.',
  'reseed.acknowledge': 'I understand the overwritten entries cannot be recovered.',
  'reseed.cancel': 'Cancel',
  'reseed.confirm': 'Overwrite and load',

  'failure.load': 'Load failed: {message}',
  'failure.reseed': 'Re-seed failed: {message}',
}
