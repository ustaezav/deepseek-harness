/**
 * `roleplayLibrary` namespace dictionaries: the sidebar entry, the library
 * page, the character editor including its opening-scene rows, and the
 * lorebook editor. Host failure messages (wire error strings) pass through
 * untranslated by policy.
 */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'entry.open': '角色库',
  'page.title': '角色库',
  'page.close': '关闭角色库',
  'tab.characters': '角色卡',
  'tab.lorebooks': '世界书',

  'list.empty.characters': '还没有角色卡。新建一张，开始扮演。',
  'list.empty.lorebooks': '还没有世界书。世界书按关键词向对话注入设定。',
  'list.updatedAt': '更新于 {time}',
  'list.entryCount': '{n} 条条目',

  'action.create': '新建',
  'action.edit': '编辑',
  'action.import': '导入',
  'action.exportJson': '导出 JSON',
  'action.exportPng': '导出 PNG',
  'error.import': '导入失败：{message}',
  'error.export': '导出失败：{message}',
  'error.play': '开始扮演失败：{message}',
  'action.duplicate': '复制',
  'action.play': '扮演',
  'action.pin': '固定',
  'action.unpin': '取消固定',
  'pinned.heading': '固定的角色',
  'action.delete': '删除',
  'action.save': '保存',
  'action.cancel': '取消',
  'action.addRow': '添加一行',
  'action.removeRow': '删除此行',
  'action.moveUp': '上移',
  'action.moveDown': '下移',

  'character.new': '新角色',
  'character.field.name': '名称',
  'character.field.description': '角色描述',
  'character.field.personality': '性格',
  'character.field.scenario': '场景',
  'character.field.first_mes': '开场白',
  'character.field.mes_example': '对话示例',
  'character.field.system_prompt': '角色自带指令',
  'character.field.post_history_instructions': '历史之后的指令',
  'character.field.alternate_greetings': '备选开场白',
  'character.field.tags': '标签',
  'character.field.creator': '作者',
  'character.field.character_version': '版本',
  'character.field.avatar': '头像 data URI',
  'character.hint.tags': '用逗号分隔',
  'character.hint.system_prompt': '会话级指令覆盖优先于这里填写的内容。',

  'scene.title': '开场场景',
  'scene.hint': '首次为会话选中此角色卡时，这些条目会作为场景事件写入日志一次。',
  'scene.field.type': '类型',
  'scene.field.name': '名称',
  'scene.field.description': '描述',
  'scene.empty': '没有开场场景。留空则会话从空场景开始。',

  'extensions.title': '导入时保留的字段',
  'extensions.hint': '这些字段本工具不解析，仅原样保存，以便导出时不丢失。',
  'extensions.empty': '没有额外字段。',

  'lorebook.new': '新世界书',
  'lorebook.field.name': '名称',
  'lorebook.field.description': '说明',
  'lorebook.entries.title': '条目',
  'lorebook.entries.empty': '没有条目。添加一条，并填写触发关键词。',
  'lorebook.field.keys': '关键词',
  'lorebook.field.content': '注入内容',
  'lorebook.field.enabled': '启用',
  'lorebook.field.insertionOrder': '顺序',
  'lorebook.hint.keys': '用逗号分隔',

  'delete.character.title': '删除角色卡',
  'delete.character.description': '将删除「{name}」，包括它的开场场景与导入时保留的字段。已经选中过这张卡的会话保留自己的记录，但会话再读取时将找不到这张卡。',
  'delete.lorebook.title': '删除世界书',
  'delete.lorebook.description': '将删除「{name}」及其全部条目。',
  'delete.acknowledge': '我明白此操作无法撤销',
  'delete.confirm': '删除',

  'error.load': '读取角色库失败：{message}',
  'error.save': '保存失败：{message}',
  'error.delete': '删除失败：{message}',
} as const

/** Key domain of this namespace. */
export type LibraryKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The character library entry, page, and both record editors. */
    roleplayLibrary: LibraryKey
  }
}

/** English dictionary. */
export const en: Record<LibraryKey, string> = {
  'entry.open': 'Character library',
  'page.title': 'Character library',
  'page.close': 'Close the character library',
  'tab.characters': 'Characters',
  'tab.lorebooks': 'Lorebooks',

  'list.empty.characters': 'No character cards yet. Create one to start a roleplay.',
  'list.empty.lorebooks': 'No lorebooks yet. A lorebook injects setting text by keyword.',
  'list.updatedAt': 'Updated {time}',
  'list.entryCount': '{n} entries',

  'action.create': 'New',
  'action.edit': 'Edit',
  'action.import': 'Import',
  'action.exportJson': 'Export JSON',
  'action.exportPng': 'Export PNG',
  'error.import': 'Import failed: {message}',
  'error.export': 'Export failed: {message}',
  'error.play': 'Could not start the session: {message}',
  'action.duplicate': 'Duplicate',
  'action.play': 'Play',
  'action.pin': 'Pin',
  'action.unpin': 'Unpin',
  'pinned.heading': 'Pinned characters',
  'action.delete': 'Delete',
  'action.save': 'Save',
  'action.cancel': 'Cancel',
  'action.addRow': 'Add a row',
  'action.removeRow': 'Remove this row',
  'action.moveUp': 'Move up',
  'action.moveDown': 'Move down',

  'character.new': 'New character',
  'character.field.name': 'Name',
  'character.field.description': 'Description',
  'character.field.personality': 'Personality',
  'character.field.scenario': 'Scenario',
  'character.field.first_mes': 'Opening message',
  'character.field.mes_example': 'Example dialogue',
  'character.field.system_prompt': "The card's own instructions",
  'character.field.post_history_instructions': 'Instructions after the history',
  'character.field.alternate_greetings': 'Alternate greetings',
  'character.field.tags': 'Tags',
  'character.field.creator': 'Creator',
  'character.field.character_version': 'Version',
  'character.field.avatar': 'Avatar data URI',
  'character.hint.tags': 'Comma separated',
  'character.hint.system_prompt': 'A session-level instruction override wins over what you write here.',

  'scene.title': 'Opening scene',
  'scene.hint': 'These entries are written to the log once, as scene events, the first time a session selects this card.',
  'scene.field.type': 'Type',
  'scene.field.name': 'Name',
  'scene.field.description': 'Description',
  'scene.empty': 'No opening scene. Leave it empty and a session starts with an empty scene.',

  'extensions.title': 'Fields kept from import',
  'extensions.hint': 'This tool does not interpret these fields; they are stored verbatim so an export loses nothing.',
  'extensions.empty': 'No extra fields.',

  'lorebook.new': 'New lorebook',
  'lorebook.field.name': 'Name',
  'lorebook.field.description': 'Description',
  'lorebook.entries.title': 'Entries',
  'lorebook.entries.empty': 'No entries. Add one and give it trigger keywords.',
  'lorebook.field.keys': 'Keywords',
  'lorebook.field.content': 'Injected text',
  'lorebook.field.enabled': 'Enabled',
  'lorebook.field.insertionOrder': 'Order',
  'lorebook.hint.keys': 'Comma separated',

  'delete.character.title': 'Delete character card',
  'delete.character.description': 'Deletes “{name}”, including its opening scene and the fields kept from import. A session that already selected this card keeps its own record, but will not find the card when it next reads it.',
  'delete.lorebook.title': 'Delete lorebook',
  'delete.lorebook.description': 'Deletes “{name}” and all of its entries.',
  'delete.acknowledge': 'I understand this cannot be undone',
  'delete.confirm': 'Delete',

  'error.load': 'Could not read the library: {message}',
  'error.save': 'Could not save: {message}',
  'error.delete': 'Could not delete: {message}',
}
