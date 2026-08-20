/**
 * `roleplaySession` namespace dictionaries: the view tab, the four pickers,
 * and the save affordance. Host failure messages (wire error strings) pass
 * through untranslated by policy.
 */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'view.title': '扮演设置',

  'character.label': '角色卡',
  'character.none': '不使用角色卡',
  'character.hint': '所选角色卡会在开场问候之前，作为一条上下文消息进入对话；未选择时本会话不扮演任何角色。',
  'character.empty': '角色库还是空的。先在角色库里新建一张角色卡。',

  'lorebook.label': '世界书',
  'lorebook.hint': '所选世界书会随本会话一同记录；命中关键词的条目会在每一步注入对话。',
  'lorebook.empty': '还没有世界书。',


  'ruleset.label': '角色扮演规则集',
  'ruleset.toggle': '让规则集充当本会话的完整系统提示词',
  'ruleset.off': '关闭后，本会话改用部署自身的提示词栈，其中不含任何角色扮演指引。',
  'ruleset.hint': '留空则使用内置规则集。填写的文本会整体替换它，成为模型读到的唯一系统提示词。',
  'ruleset.placeholder': '留空以使用内置规则集。',

  'action.save': '保存',
  'action.reset': '放弃修改',
  'state.dirty': '有未保存的修改',
  'state.saved': '已保存，将在下一次请求生效。',
  'failure.save': '保存失败：{message}',
  'failure.load': '读取失败：{message}',
} as const

/** Every copy key this namespace defines. */
export type RoleplaySessionKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The roleplay selection panel's copy. */
    roleplaySession: RoleplaySessionKey
  }
}

/** English dictionary. */
export const en: Record<RoleplaySessionKey, string> = {
  'view.title': 'Roleplay',

  'character.label': 'Character card',
  'character.none': 'No character card',
  'character.hint': 'The selected card enters the conversation as a context message ahead of the greeting; with none selected this session plays no character.',
  'character.empty': 'The library is empty. Create a card in the character library first.',

  'lorebook.label': 'Lorebooks',
  'lorebook.hint': 'Selected lorebooks are recorded with this session; entries whose keys are spoken are injected into the conversation at each step.',
  'lorebook.empty': 'No lorebooks yet.',


  'ruleset.label': 'Roleplay ruleset',
  'ruleset.toggle': 'Make the ruleset this session\'s whole system prompt',
  'ruleset.off': 'With this off, the session falls back to the deployment\'s own prompt stack, which carries no roleplay guidance.',
  'ruleset.hint': 'Leave empty to use the built-in ruleset. Text here replaces it outright and becomes the only system prompt the model reads.',
  'ruleset.placeholder': 'Leave empty to use the built-in ruleset.',

  'action.save': 'Save',
  'action.reset': 'Discard changes',
  'state.dirty': 'Unsaved changes',
  'state.saved': 'Saved; it takes effect on the next request.',
  'failure.save': 'Save failed: {message}',
  'failure.load': 'Load failed: {message}',
}
