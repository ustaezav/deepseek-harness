/** `roleplayCompose` namespace dictionaries for the composer's mark commands. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'roleplayCompose'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'mark.dialogue.label': '对白',
  'mark.dialogue.description': '本回合是你的角色说出口的话',
  'mark.action.label': '动作',
  'mark.action.description': '本回合是你的角色的动作或你描述的场景',
  'mark.narration.label': '旁白',
  'mark.narration.description': '本回合是你在故事之外指引剧情，对模型而非角色说话',
} satisfies Record<string, string>

/** The roleplayCompose namespace key union. */
export type RoleplayComposeKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'mark.dialogue.label': 'Dialogue',
  'mark.dialogue.description': 'This turn is your character speaking aloud',
  'mark.action.label': 'Action',
  'mark.action.description': 'This turn is your character acting, or the scene as you describe it',
  'mark.narration.label': 'Narration',
  'mark.narration.description': 'This turn directs the story from outside it, addressing the model',
} satisfies Record<RoleplayComposeKey, string>
