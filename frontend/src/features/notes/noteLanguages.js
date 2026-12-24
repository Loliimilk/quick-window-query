export const noteLanguages = {
  en: { name: 'English', targetLanguage: 'ru', root: 'language:en', phrases: 'phrases:en', personal: 'personal:en', canvas: 'canvas:language:en', graph: 'graph:en' },
  ja: { name: '日本語', targetLanguage: 'ru', root: 'language:ja', phrases: 'phrases:ja', personal: 'personal:ja', canvas: 'canvas:language:ja', graph: 'graph:ja' }
}

export function languageForNote({ sourceLanguage, targetLanguage }) {
  const source = sourceLanguage?.split('-')[0]
  const target = targetLanguage?.split('-')[0]
  const workspace = noteLanguages[source]
  return workspace && (!target || target === workspace.targetLanguage) ? source : null
}

export function languageForFolder(folderId, folders) {
  const visited = new Set()
  while (folderId && !visited.has(folderId)) {
    const language = Object.keys(noteLanguages).find(id => noteLanguages[id].root === folderId)
    if (language) return language
    visited.add(folderId)
    folderId = folders.find(folder => folder.id === folderId)?.parentId
  }
  return null
}

export const languageForGraph = id => Object.keys(noteLanguages).find(language => noteLanguages[language].graph === id)
export const isPhrasesFolder = id => Object.values(noteLanguages).some(language => language.phrases === id)
export const isLanguageFolder = id => Object.values(noteLanguages).some(language =>
  language.root === id || language.phrases === id || language.personal === id)
export const personalNoteDestination = id => Object.values(noteLanguages).find(language => language.root === id)?.personal ?? id
export const isLanguageCanvas = id => Object.values(noteLanguages).some(language => language.canvas === id)

export const languageExamples = [
  {
    id: 'example-rain', source: 'example', sourceLanguage: 'en',
    parts: [{ text: 'I went for a walk' }, { text: ' even though it was raining.' }],
    translation: 'Несмотря на дождь, я вышел на прогулку.',
    constructions: [{
      id: 'concession', category: 'structure', refs: [1],
      description: 'Even though вводит уступку: дождь мог помешать прогулке, но прогулка всё равно состоялась.'
    }]
  },
  {
    id: 'example-rain', source: 'example', sourceLanguage: 'ja',
    parts: [{ text: '雨が降っていた' }, { text: 'のに' }, { text: '、散歩に出かけました。' }],
    translation: 'Несмотря на дождь, я вышел на прогулку.',
    constructions: [{
      id: 'concession', category: 'structure', refs: [1],
      description: 'のに связывает две части и подчёркивает неожиданный результат: шёл дождь, но говорящий всё равно вышел на прогулку.'
    }]
  }
]

function example(sourceLanguage, id, category, before, highlight, after, translation, description) {
  return {
    id: 'example-' + id,
    source: 'example',
    sourceLanguage,
    parts: [{ text: before }, { text: highlight }, { text: after }],
    translation,
    constructions: [{ id, category, refs: [1], description }]
  }
}

export const practiceExamples = [
  example('en', 'present-perfect', 'tense', 'We ', 'have lived here since 2020', '.',
    'Мы живём здесь с 2020 года.',
    'Have lived связывает прошлое с настоящим: мы поселились здесь в 2020 году и всё ещё здесь живём. Since называет момент начала.'),
  example('en', 'deduction', 'modality', 'You ', 'must be tired', ' after that trip.',
    'Ты, наверное, устал после этой поездки.',
    'Must здесь выражает уверенный вывод по ситуации. Говорящий предполагает, что поездка утомила собеседника.'),
  example('en', 'ice', 'idiom', 'She told a joke to ', 'break the ice', '.',
    'Она пошутила, чтобы разрядить обстановку.',
    'Break the ice значит снять неловкость в начале разговора или знакомства.'),
  example('en', 'articles', 'articles', 'I saw ', 'a cat. The cat', ' was asleep on the stairs.',
    'Я увидел кошку. Она спала на лестнице.',
    'A cat вводит кошку в рассказ впервые. The cat указывает на ту же кошку, о которой слушатель уже знает.'),
  example('en', 'actual', 'false_friend', 'The ', 'actual', ' cost was lower than we expected.',
    'Фактическая стоимость оказалась ниже, чем мы ожидали.',
    'Actual означает «фактический» или «реальный». Для «актуальный» подойдут current или relevant, в зависимости от смысла.'),
  example('ja', 'experience', 'tense', '京都に', '行ったことがあります', '。',
    'Я уже бывал в Киото.',
    'Форма на た + ことがある говорит об опыте. Здесь важно, что поездка когда-то была. Дата поездки не уточняется.'),
  example('ja', 'permission', 'modality', 'ここで写真を', '撮ってもいいですか', '。',
    'Можно здесь фотографировать?',
    'Форма на て + もいいですか вежливо спрашивает разрешения. 撮る значит «снимать» или «фотографировать».'),
  example('ja', 'cat-hands', 'idiom', '今日は忙しくて、', '猫の手も借りたい', 'くらいです。',
    'Сегодня столько дел, что любая помощь пригодится.',
    '猫の手も借りたい буквально значит «хочу одолжить даже кошачью лапу». Так говорят, когда дел навалилось слишком много.'),
  example('ja', 'relative-clause', 'word_order', '', '昨日買った', '本を読みました。',
    'Я прочитал книгу, которую купил вчера.',
    '昨日買った стоит перед 本 и уточняет, о какой книге речь. В японском определяющая часть идёт перед существительным.'),
  example('ja', 'place-particle', 'prepositions', '図書館', 'で', '勉強します。',
    'Я занимаюсь в библиотеке.',
    'Частица で после 図書館 указывает место действия. В этом предложении действие — 勉強する, «заниматься».')
]

const extraJapaneseExplanations = {
  'example-rain': [
    { id: 'ongoing-past', category: 'tense', refs: [0], description: '降っていた описывает дождь, который уже шёл в тот момент. Это прошедшая форма 降っている.' }
  ],
  'example-experience': [
    { id: 'destination', category: 'particles', refs: [0], description: 'に после 京都 обозначает пункт назначения: «в Киото».' }
  ],
  'example-permission': [
    { id: 'permission-place-object', category: 'particles', refs: [0], description: 'で в ここで указывает место съёмки, а を в 写真を отмечает объект действия.' }
  ],
  'example-cat-hands': [
    { id: 'degree', category: 'structure', refs: [2], description: 'くらい обозначает степень: дел столько, что пригодилась бы даже кошачья лапа.' }
  ],
  'example-relative-clause': [
    { id: 'relative-past', category: 'tense', refs: [1], description: '買った — прошедшая форма 買う. Вместе с 昨日 она сообщает, что книгу купили вчера.' }
  ],
  'example-place-particle': [
    { id: 'place-order', category: 'word_order', refs: [0, 1, 2], description: 'Место действия 図書館で стоит перед сказуемым 勉強します. Частица присоединяется к слову «библиотека».' }
  ]
}

export function updateExampleExplanations(note) {
  if (note.source !== 'example' || note.sourceLanguage !== 'ja') return note
  if (!Object.hasOwn(extraJapaneseExplanations, note.sourceId)) return note
  const extra = extraJapaneseExplanations[note.sourceId]
  const explanations = note.explanations.map(item =>
    item.id === 'place-particle' && item.category === 'prepositions'
      ? { ...item, category: 'particles' }
      : item)
  const missing = extra.filter(item => !explanations.some(existing => existing.id === item.id))
  if (!missing.length && explanations.every((item, index) => item === note.explanations[index])) return note
  return { ...note, explanations: [...explanations, ...missing] }
}
