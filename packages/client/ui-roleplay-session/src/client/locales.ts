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

  'memory.trigger': '保存本次记忆',
  'memory.trigger.pending': '正在整理…',
  'memory.trigger.disabled': '先选择一张角色卡，才有可记忆的对象。',
  'memory.trigger.hint': '由一次辅助模型调用把本次对话整理成候选记忆；在你逐条确认之前，不会写入任何内容。',
  'memory.title': '确认要保存的记忆',
  'memory.standing': '被你勾选的文本会存在这个角色身上，并在此后每一次与它的会话开始时读回给模型。它是角色长期遵循的设定，而不只是一份存档。逐条确认后再保存。',
  'memory.section.memories': '记忆',
  'memory.section.cardEdits': '角色卡改动',
  'memory.kind.summary': '摘要',
  'memory.kind.promise': '已兑现的承诺',
  'memory.kind.achievement': '成就',
  'memory.diff.before': '当前',
  'memory.diff.after': '改为',
  'memory.action.apply': '保存所选（{count} / {total}）',
  'memory.action.cancel': '取消',
  'memory.action.close': '关闭',
  'memory.empty': '这次对话没有整理出值得保存的内容。',
  'memory.done': '已保存 {count} 项。',
  'memory.done.next': '它们会在下一次选择这张角色卡的会话中生效；当前会话的角色描述已经写定，不会被改写。',
  'memory.failure.propose': '整理失败：{message}',
  'memory.failure.apply': '保存失败：{message}',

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

  'memory.trigger': 'Save memories',
  'memory.trigger.pending': 'Reading the session…',
  'memory.trigger.disabled': 'Select a character card first; there is nothing to remember about otherwise.',
  'memory.trigger.hint': 'One auxiliary model call condenses this conversation into candidate memories. Nothing is written until you accept each part.',
  'memory.title': 'Confirm what to remember',
  'memory.standing': 'Text you accept is stored on this character and read back to the model at the start of every future session with them. It becomes standing instruction the character follows, not just a saved note. Accept each part deliberately.',
  'memory.section.memories': 'Memories',
  'memory.section.cardEdits': 'Character changes',
  'memory.kind.summary': 'Summary',
  'memory.kind.promise': 'Promise kept',
  'memory.kind.achievement': 'Achievement',
  'memory.diff.before': 'Before',
  'memory.diff.after': 'After',
  'memory.action.apply': 'Apply {count} of {total}',
  'memory.action.cancel': 'Cancel',
  'memory.action.close': 'Close',
  'memory.empty': 'This session produced nothing worth keeping.',
  'memory.done': 'Wrote {count} item(s).',
  'memory.done.next': 'They take effect in the NEXT session with this character; the description this session already logged is frozen and is not rewritten.',
  'memory.failure.propose': 'Extraction failed: {message}',
  'memory.failure.apply': 'Save failed: {message}',

  'action.save': 'Save',
  'action.reset': 'Discard changes',
  'state.dirty': 'Unsaved changes',
  'state.saved': 'Saved; it takes effect on the next request.',
  'failure.save': 'Save failed: {message}',
  'failure.load': 'Load failed: {message}',
}
