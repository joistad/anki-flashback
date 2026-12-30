/* Unit tests for Migaku card syntax, readings, definitions, and deck labels.
 * Examples follow the study.migaku.com parser and Jon's retest strings.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console };
ctx.globalThis = ctx;
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'src/stats.js'), 'utf8'), ctx);
const S = ctx.MigakuFlashbackStats;

let failed = 0;
function check(name, cond, detail) {
  if (cond) console.log('ok', name);
  else {
    failed += 1;
    console.error('FAIL', name, detail || '');
  }
}

const cases = [
  // Japanese: bundle syntax word[reading;pos]
  ['ja', '好[す;o]き', '好き', true, 'す'],
  ['ja', 'りんご[りんご;n]', 'りんご', false, ''],
  ['ja', '日本語[にほんご;n]', '日本語', true, 'にほんご'],
  // Mandarin: numbered pinyin becomes tone marks
  ['zh', '法语[fa3 yu3;其他专名]', '法语', true, 'fǎ yǔ'],
  ['zh', '学习[xue2 xi2;v]', '学习', true, 'xué xí'],
  // Cantonese: numeric jyutping stays numeric
  ['yue', '早晨[zou2 san4;n]', '早晨', true, 'zou2 san4'],
  ['yue', '唔該[m4 goi1;v]', '唔該', true, 'm4 goi1'],
  // Korean: bracket POS and colon syntax from Migaku grammar examples and the retest
  ['ko', '신말[$:nng]', '신말', false, ''],
  ['ko', '이게[$:np]', '이게', false, ''],
  ['ko', '이다[이다:v::$:]', '이다', false, ''],
  ['ko', '인[이다:v::$:]', '인', false, ''],
  ['ko', '예쁘다:a::$:', '예쁘다', false, ''],
  ['ko', '있다:v::$:', '있다', false, ''],
  ['ko', '미안하다:a::$:', '미안하다', false, ''],
  // Alphabetic languages: EuropeanParser keeps the surface word
  ['es', 'resucitar[resucitar,v.]', 'resucitar', false, ''],
  ['es', '¿Habla[hablar,verb] en serio[serio,noun,m]', '¿Habla en serio', false, ''],
  ['fr', 'flâner[flâner,verb]', 'flâner', false, ''],
  ['de', 'Haus[Haus,noun,n]', 'Haus', false, ''],
  ['it', 'allora[allora,adv]', 'allora', false, ''],
  ['pt', 'saudade[saudade,noun,f]', 'saudade', false, ''],
  ['en', 'wander[wander,verb]', 'wander', false, ''],
  ['vi', 'nhớ[nhớ,verb]', 'nhớ', false, ''],
  ['vi', 'cảm ơn[cảm ơn,verb]', 'cảm ơn', false, ''],
];

for (const [lang, raw, plain, ruby, reading] of cases) {
  const got = S.plainSyntax(raw);
  const html = S.rubySyntax(raw, lang);
  check(lang + ' plain ' + raw, got === plain, got);
  check(lang + ' ruby flag ' + raw, html.includes('<ruby>') === ruby, html);
  if (reading) check(lang + ' reading ' + raw, html.includes(reading), html);
  check(lang + ' no syntax leak ' + raw, !/\$:|\[|verb|noun/.test(html.replace(/<[^>]+>/g, '')), html);
}

check('tone fa3 yu3', S.tonePinyin('fa3 yu3') === 'fǎ yǔ', S.tonePinyin('fa3 yu3'));
check('citation 很好', S.rubySyntax('很好[hen3 hao3;a]', 'zh').includes('hěn hǎo'), S.rubySyntax('很好[hen3 hao3;a]', 'zh'));
check('joined pinyin', S.tonePinyin('hen3hao3') === 'hěn hǎo', S.tonePinyin('hen3hao3'));
check('definition', S.cleanDefinition('【法语】fǎ yǔ ★★★★ 1. French (language)') === 'French (language)', S.cleanDefinition('【法语】fǎ yǔ ★★★★ 1. French (language)'));

const card = S.renderCard({
  id: '1',
  primaryField: '法语[fa3 yu3;其他专名]',
  secondaryField: 'fa3 yu3',
  fields: ['我在学法语。', '【法语】fǎ yǔ ★★★★ 1. French (language)', 'r2://media/photo.jpg'].join('\u001f'),
  interval: 4, failCount: 0, reviewCount: 2,
}, 'Mining · Mandarin', 'zh', { fields: [{ name: 'Word' }, { name: 'Reading' }, { name: 'Sentence' }, { name: 'Definition' }, { name: 'Image', type: 2 }] });
check('card ruby tone', card.q.includes('fǎ yǔ') && card.q.includes('<ruby>'), card.q);
check('card definition', card.a.includes('French (language)') && !card.a.includes('★★★★') && !card.a.includes('【'), card.a);
check('card no media note', !card.q.includes('Image stored') && !card.q.includes('mgk-miss') && !card.q.includes('<img'), card.q);

const ko = S.renderCard({
  id: '2', primaryField: '예쁘다:a::$:', secondaryField: '', fields: '꽃이 예쁘다.',
  interval: 3, failCount: 0, reviewCount: 1,
}, 'Mining · Korean', 'ko', null);
check('korean card', ko.q.includes('예쁘다') && !ko.q.includes('::$:') && !ko.q.includes('<ruby>'), ko.q);

const day = S.dateToDay(new Date(2026, 5, 1));
const snap = {
  decks: [
    { id: '1', name: 'Mining', lang: 'ja', del: 1 },
    { id: '2', name: 'Mining', lang: 'de', del: 0 },
    { id: '3', name: 'Div', lang: 'pt', del: 0 },
    { id: '4', name: 'Div', lang: 'fr', del: 0 },
  ],
  cards: [
    { id: '11', deckId: '1', cardTypeId: '1', primaryField: 'a', secondaryField: '', fields: '', interval: 2, failCount: 0, reviewCount: 1, del: 0 },
    { id: '12', deckId: '2', cardTypeId: '1', primaryField: 'b', secondaryField: '', fields: '', interval: 2, failCount: 0, reviewCount: 1, del: 0 },
    { id: '13', deckId: '3', cardTypeId: '1', primaryField: 'c', secondaryField: '', fields: '', interval: 2, failCount: 0, reviewCount: 1, del: 0 },
    { id: '14', deckId: '4', cardTypeId: '1', primaryField: 'd', secondaryField: '', fields: '', interval: 2, failCount: 0, reviewCount: 1, del: 0 },
  ],
  cardTypes: [],
  reviews: [
    { id: '21', day, cardId: '11', deckId: '1', type: 2, duration: 8, del: 0 },
    { id: '22', day, cardId: '12', deckId: '2', type: 2, duration: 8, del: 0 },
    { id: '23', day, cardId: '13', deckId: '3', type: 2, duration: 8, del: 0 },
    { id: '24', day, cardId: '14', deckId: '4', type: 2, duration: 8, del: 0 },
  ],
};
const data = S.compute(snap, 2026, new Date(2026, 11, 30));
const names = data.decks.map((d) => d.name).sort();
check('deck labels', names.join('|') === 'Div · French|Div · Portuguese|Mining · German|Mining · Japanese', names.join('|'));

const merged = S.compute({
  decks: [
    { id: '1', name: 'Mining', lang: 'ja', del: 1 },
    { id: '2', name: 'Mining', lang: 'ja', del: 0 },
  ],
  cards: [
    { id: '11', deckId: '1', primaryField: 'a', secondaryField: '', fields: '', interval: 1, failCount: 0, reviewCount: 1, del: 0 },
    { id: '12', deckId: '2', primaryField: 'b', secondaryField: '', fields: '', interval: 1, failCount: 0, reviewCount: 1, del: 0 },
  ],
  cardTypes: [],
  reviews: [
    { id: '21', day, cardId: '11', deckId: '1', type: 2, duration: 4, del: 0 },
    { id: '22', day, cardId: '12', deckId: '2', type: 2, duration: 6, del: 0 },
  ],
}, 2026, new Date(2026, 11, 30));
check('merged decks', merged.decks.length === 1 && merged.decks[0].name === 'Mining' && merged.decks[0].reviews === 2 && merged.decks[0].seconds === 10, JSON.stringify(merged.decks));

const back = S.renderCard({
  id: '3', primaryField: '建议[jian4 yi4;n]', secondaryField: '我建议你休息。',
  fields: 'to suggest', interval: 30, failCount: 4, reviewCount: 8,
}, 'Mining', 'zh', null);
check('answer uses meaning', back.a.includes('to suggest') && back.a.indexOf('mgk-tr">我建议') < 0, back.a);

const typed = S.renderCard({
  id: '4',
  primaryField: '建议[jian4 yi4;n]',
  secondaryField: '我建议你休息。',
  fields: JSON.stringify(['建议[jian4 yi4;n]', '我建议你休息。', 'to suggest', 'r2://image']),
  interval: 30, failCount: 4, reviewCount: 8,
}, 'Mining', 'zh', {
  fields: [
    { name: 'Word', type: 'SYNTAX' },
    { name: 'Sentence', type: 'SYNTAX' },
    { name: 'Definitions', type: 'TEXT' },
    { name: 'Image', type: 'IMAGE' },
  ],
});
check('meaning from card type field', typed.a.includes('to suggest') && typed.a.indexOf('mgk-tr">我建议') < 0, typed.a);
const academy = S.renderCard({
  id: '6', cardTypeId: '4', primaryField: '建议[jian4 yi4;n]', secondaryField: '我建议你休息。',
  fields: JSON.stringify(['建议[jian4 yi4;n]', '我建议你休息。', '{"translation":"to suggest"}']),
  words: '', interval: 28, failCount: 3, reviewCount: 4,
}, 'Mandarin Academy - Level 1', 'zh', null);
check('academy json meaning', academy.a.includes('to suggest'), academy.a);
const course = S.renderCard({
  id: '7', cardTypeId: '4', primaryField: '建议', secondaryField: '',
  fields: ['建议[jian4 yi4;n]', '我建议你休息。', 'I suggest you rest.', 'to suggest'].join('\u001f'),
  words: '', interval: 28, failCount: 3, reviewCount: 4,
}, 'Mandarin Academy - Level 1', 'zh', { name: 'Course Word', lang: 'es', fields: [{ name: '', type: 'TEXT' }] });
check('course field translation', course && course.a.includes('I suggest you rest') && course.q.includes('建议'), course && course.a);
const wrappedCourse = S.renderCard({
  id: '9', cardTypeId: '4', primaryField: '设备', secondaryField: '',
  fields: JSON.stringify([['设备', '这些设备很好买。', 'These devices are easy to buy.', ''].join('\u001f')]),
  words: '', interval: 28, failCount: 3, reviewCount: 4,
}, 'Mandarin Academy - Level 1', 'zh', { name: 'Course Word', lang: 'es', fields: [{ name: '', type: 'TEXT' }] });
check('wrapped course translation', wrappedCourse && wrappedCourse.a.includes('These devices are easy to buy'), wrappedCourse && wrappedCourse.a);
const nested = S.renderCard({
  id: '10', cardTypeId: '4', primaryField: '建议', secondaryField: '',
  fields: JSON.stringify([{ payload: { sentenceTranslation: 'nested English meaning' } }]),
  words: '', interval: 4, failCount: 1, reviewCount: 1,
}, 'Academy', 'zh', { name: 'Course Word', fields: [{ name: '', type: 'TEXT' }] });
check('nested translation key', nested && nested.a.includes('nested English meaning'), nested && nested.a);
const mined = S.renderCard({
  id: '8', primaryField: '设备', secondaryField: '',
  fields: JSON.stringify(['设备', '这些设备很好买。', 'These devices are easy to buy.', '']),
  interval: 10, failCount: 1, reviewCount: 2,
}, 'Mining', 'zh', { fields: [
  { name: 'Word', type: 'SYNTAX' }, { name: 'Sentence', type: 'SYNTAX' },
  { name: 'Translated Sentence', type: 'TEXT' }, { name: 'Definitions', type: 'TEXT' },
] });
check('translated sentence fallback', mined.a.includes('These devices are easy to buy'), mined.a);
const bare = S.renderCard({
  id: '5', primaryField: '设备', secondaryField: '这些设备很好买', fields: '', interval: 1, failCount: 0, reviewCount: 1,
}, 'Mining', 'zh', null);
check('no meaning does not repeat the sentence', bare && bare.a.includes('Mining') && bare.a.indexOf('mgk-tr">这些设备') < 0 && bare.q !== bare.a, bare && bare.a);
check('card text clamps with ellipsis', /mgk-sent\{[^}]*-webkit-line-clamp:3/.test(typed.css) && /text-overflow:ellipsis/.test(typed.css), typed.css);
check('stored hen2 hao2 marks', S.tonePinyin('hen2 hao2') === 'hén háo', S.tonePinyin('hen2 hao2'));

const streakReviews = [];
let streakId = 1;
for (let dt = new Date(2025, 11, 24); dt <= new Date(2026, 1, 26); dt = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + 1)) {
  streakReviews.push({ id: String(streakId++), day: S.dateToDay(dt), cardId: '1', deckId: '1', type: 2, duration: 5, del: 0 });
}
const streakData = S.compute({
  decks: [{ id: '1', name: 'Mining', lang: 'zh', del: 0 }],
  cards: [{ id: '1', deckId: '1', primaryField: '设备', secondaryField: '', fields: '', interval: 1, failCount: 0, reviewCount: 1, del: 0 }],
  cardTypes: [],
  reviews: streakReviews,
}, 2026, new Date(2026, 11, 30));
check('year boundary streak', streakData.streak.longest === 65 && streakData.streak.start === '2025-12-24' && streakReviews.length === 65, JSON.stringify(streakData.streak));

const encodedBlob = '~' + 'QmFzZTY0RXhhbXBsZUVuY29kZWRQYXlsb2FkMTIzNDU2Nzg5MA'.repeat(12);
const encodedCourse = S.renderCard({
  id: '11', cardTypeId: '4', primaryField: '建议[jian4 yi4;n]', secondaryField: '我建议你休息。',
  fields: encodedBlob, words: '建议[jian4 yi4;n]', interval: 28, failCount: 3, reviewCount: 4,
}, 'Mandarin Academy - Level 1', 'zh', { name: 'Course Word', lang: 'es', fields: [{ name: '', type: 'TEXT' }] });
check('encoded course card keeps plain text', encodedCourse && encodedCourse.q.includes('建议') && encodedCourse.q.includes('我建议你休息') && encodedCourse.q.includes('jiàn yì'), encodedCourse && encodedCourse.q);
check('encoded course field stays hidden', encodedCourse && !encodedCourse.q.includes(encodedBlob) && !encodedCourse.a.includes(encodedBlob) && !encodedCourse.a.includes('QmFzZTY0'), encodedCourse && encodedCourse.a);
check('answer side differs without a translation', encodedCourse && encodedCourse.a !== encodedCourse.q && encodedCourse.a.includes('Failed 3×'), encodedCourse && encodedCourse.a);
const marked = S.renderCard({
  id: '12', cardTypeId: '4', primaryField: '建议[jian4 yi4;n]',
  secondaryField: '老师的 <strong>建议</strong> 我们会考虑的。<img src=x onerror=alert(1)>',
  fields: encodedBlob, words: '建议[jian4 yi4;n]', interval: 8, failCount: 8, reviewCount: 9,
}, 'Mandarin Academy - Level 1', 'zh', { name: 'Course Word', lang: 'es', fields: [{ name: '', type: 'TEXT' }] });
check('academy emphasis renders', marked && marked.q.includes('<strong>建议</strong>') && !marked.q.includes('&lt;strong&gt;') && !marked.q.includes('<img') && marked.q.includes('老师的') && !marked.q.includes('的 建议'), marked && marked.q);

if (failed) {
  console.error(failed + ' failed');
  process.exit(1);
}
console.log('all passed');
