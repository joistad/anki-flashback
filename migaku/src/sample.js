/* Made-up Migaku collection for demos, screenshots, and tests. No real study data. */
(function (root) {
  'use strict';

  const Stats = root.MigakuFlashbackStats;

  function svgImage(label, hue) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="hsl(${hue},70%,88%)"/><text x="160" y="100" text-anchor="middle" font-size="28" font-family="sans-serif" fill="#1a1228">${label}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  const CARDS = [
    ['ja', 'Core Japanese', '日本語', 'にほんご', '日本語を勉強しています。', 'Japanese language', 48],
    ['ja', 'Core Japanese', '食べる', 'たべる', '朝ごはんを食べる。', 'to eat', 36],
    ['ja', 'Core Japanese', '電車', 'でんしゃ', '電車が遅れています。', 'train', 22],
    ['ja', 'Core Japanese', '約束', 'やくそく', '約束を守ります。', 'promise', 12],
    ['zh', 'Mandarin sentences', '学习', 'xuéxí', '我每天学习中文。', 'to study', 40],
    ['zh', 'Mandarin sentences', '朋友', 'péngyou', '他是我的好朋友。', 'friend', 28],
    ['zh', 'Mandarin sentences', '已经', 'yǐjīng', '我已经吃过了。', 'already', 9],
    ['yue', 'Cantonese daily', '早晨', 'zou2 san4', '早晨，食咗飯未？', 'good morning', 33],
    ['yue', 'Cantonese daily', '唔該', 'm4 goi1', '唔該借一借。', 'thank you / excuse me', 18],
    ['yue', 'Cantonese daily', '而家', 'ji4 gaa1', '而家幾點？', 'now', 7],
    ['es', 'Spanish reader', 'madrugar', '', 'Tengo que madrugar mañana.', 'to get up early', 55],
    ['es', 'Spanish reader', 'sobremesa', '', 'La sobremesa duró una hora.', 'after-meal conversation', 26],
    ['es', 'Spanish reader', 'estrenar', '', 'Voy a estrenar los zapatos.', 'to use for the first time', 14],
    ['fr', 'French words', 'flâner', '', 'J’aime flâner le dimanche.', 'to stroll', 31],
    ['fr', 'French words', 'retrouvailles', '', 'Quelles belles retrouvailles !', 'reunion', 11],
    ['ko', 'Mining', '예쁘다:a::$:', '', '꽃이 예쁘다.', 'to be pretty', 20],
    ['de', 'Mining', 'Haus[Haus,noun,n]', '', 'Das Haus ist groß.', 'house', 19],
    ['pt', 'Mining', 'saudade[saudade,noun,f]', '', 'Estou com saudade.', 'longing', 17],
    ['vi', 'Mining', 'nhớ[nhớ,verb]', '', 'Tôi nhớ nhà.', 'to miss', 16],
    ['it', 'Italian words', 'allora[allora,adv]', '', 'Allora, andiamo.', 'then / so', 15],
    ['en', 'English words', 'wander[wander,verb]', '', 'We wander the old streets.', 'to walk without a plan', 14],
    ['zh', 'Mining', '法语[fa3 yu3;其他专名]', 'fa3 yu3', '我在学法语。', '【法语】fǎ yǔ ★★★★ 1. French (language)', 18],
    ['ja', 'Mining', '好[す;o]き', 'すき', '猫が好きです。', 'to like', 21],
    ['ja', 'Core Japanese', '木漏れ日', 'こもれび', '木漏れ日がきれいです。', 'sunlight through leaves', 60],
    ['zh', 'Mandarin sentences', '加油', 'jiāyóu', '加油，你可以的！', 'go for it', 44],
    ['zh', 'Mandarin Academy - Level 1', '建议[jian4 yi4;n]', '', '我建议你先休息一下，因为这条学院例句故意写得很长，用来确认卡片上的长句会被收住。', 'I suggest you rest first.', 28],
    ['fr', 'French words', 'meute', '', 'La meute a traversé la ville après Tchernobyl, et la phrase continue encore pour remplir toute la carte.', 'pack', 22],
    ['yue', 'Cantonese daily', '得閒', 'dak1 haan4', '得閒飲茶。', 'free / available', 25],
  ];
  // Extra made-up cards so the sample year has a believable pile of new cards.
  const EXTRA = [
    ['ja', 'Core Japanese', '図書館', 'としょかん', '図書館で本を借ります。', 'library'],
    ['ja', 'Core Japanese', '散歩', 'さんぽ', '夕方に散歩します。', 'a walk'],
    ['zh', 'Mandarin sentences', '天气', 'tiānqì', '今天天气很好。', 'weather'],
    ['zh', 'Mandarin sentences', '地铁', 'dìtiě', '我坐地铁上班。', 'subway'],
    ['yue', 'Cantonese daily', '食飯', 'sik6 faan6', '一齊食飯啦。', 'eat a meal'],
    ['es', 'Spanish reader', 'madrugada', '', 'Salimos de madrugada.', 'early morning'],
    ['fr', 'French words', 'bouquin', '', 'J’ai fini ce bouquin.', 'book'],
  ];
  for (let n = 0; n < 6; n++) {
    EXTRA.forEach((c, i) => {
      CARDS.push([c[0], c[1], c[2], c[3], c[4], c[5], 18 + ((n * 7 + i) % 40)]);
    });
  }

  function buildSnapshot(year) {
    year = year || new Date().getFullYear();
    const decks = [];
    const deckIds = {};
    const langs = [
      ['ja', 'Core Japanese'],
      ['zh', 'Mandarin sentences'],
      ['zh', 'Mandarin Academy - Level 1'],
      ['yue', 'Cantonese daily'],
      ['es', 'Spanish reader'],
      ['fr', 'French words'],
      ['ko', 'Mining'],
      ['de', 'Mining'],
      ['pt', 'Mining'],
      ['vi', 'Mining'],
      ['zh', 'Mining'],
      ['ja', 'Mining'],
      ['it', 'Italian words'],
      ['en', 'English words'],
    ];
    langs.forEach((pair, i) => {
      const id = 100 + i;
      deckIds[pair[0] + '\n' + pair[1]] = id;
      decks.push({ id, name: pair[1], lang: pair[0], del: 0 });
    });

    const cards = CARDS.map((c, i) => ({
      id: 1000 + i,
      deckId: deckIds[c[0] + '\n' + c[1]],
      cardTypeId: c[1].indexOf('Academy') >= 0 ? 4 : 1,
      primaryField: c[2],
      secondaryField: c[3] || '',
      fields: c[1].indexOf('Academy') >= 0
        ? [c[2], c[4], c[5], c[5]].join('\u001f')
        : [c[4], c[5], svgImage(c[2], 20 + i * 18)].join('\u001f'),
      interval: c[6],
      failCount: 0,
      reviewCount: 0,
      del: 0,
    }));

    const cardTypes = [{
      id: 4, lang: 'es', name: 'Course Word', del: 0,
      fields: [{ name: '', type: 'TEXT' }],
    }, {
      id: 1, lang: 'ja', name: 'Migaku', del: 0,
      fields: [
        { name: 'Word', type: 0 },
        { name: 'Reading', type: 0 },
        { name: 'Sentence', type: 0 },
        { name: 'Translation', type: 0 },
        { name: 'Image', type: 2 },
      ],
    }];

    const reviews = [];
    let rid = Date.UTC(year, 0, 2, 19, 10, 0);
    const start = Stats.dateToDay(new Date(year, 0, 1));
    const today = Stats.migakuToday();
    const last = today.getFullYear() === year ? today : new Date(year, 11, 31);
    const endOffset = Math.round((last - new Date(year, 0, 1)) / 86400000);

    // A long streak through spring, a quiet summer patch, and a huge day in October.
    for (let offset = 0; offset <= endOffset; offset++) {
      const date = new Date(year, 0, 1 + offset);
      const day = start + offset;
      const dow = date.getDay();
      let n = 18 + ((offset * 7) % 11);
      if (offset < 46) n = 28 + (offset % 9); // streak
      if (date.getMonth() === 6 && offset % 3 === 0) n = 0; // quieter July
      if (dow === 0 && date.getMonth() !== 2) n = Math.max(0, n - 8);
      if (date.getMonth() === 9 && date.getDate() === 12) n = 186; // biggest day
      if (n <= 0) continue;
      for (let i = 0; i < n; i++) {
        const card = cards[(offset + i) % cards.length];
        const hour = (offset % 5 === 0) ? 7 : (19 + (i % 4));
        const when = new Date(year, date.getMonth(), date.getDate(), hour, (i * 3) % 60, i % 50);
        rid = Math.max(rid + 1, when.getTime());
        let type = 2;
        // Each sample card is learned once, spread across the year.
        if (!card._learned) { type = 0; card._learned = true; }
        // Nemesis: card 3 (約束) fails often. Glow-up: card 10 (sobremesa) failed early, later passed, interval 26.
        if (card.id === 1003 && i % 4 === 0) type = 1;
        if (card.id === 1010 && date.getMonth() < 3 && i % 3 === 0) type = 1;
        if (card.id === 1006 && i % 11 === 0) type = 1;
        reviews.push({
          id: rid,
          day,
          cardId: card.id,
          deckId: card.deckId,
          type,
          duration: type === 0 ? 16 : 7 + (i % 5),
          del: 0,
        });
        card.reviewCount += 1;
        if (type === 1) card.failCount += 1;
      }
    }

    // Previous-year reviews so the year-over-year chip has something to compare.
    // These sit on the same cards, and they are dated before this year, so they
    // do not count as this year's new cards.
    const prevStart = Stats.dateToDay(new Date(year - 1, 0, 1));
    for (let i = 0; i < 6200; i++) {
      const card = cards[i % cards.length];
      reviews.push({
        id: Date.UTC(year - 1, 0, 1, 20, 0, 0) + i * 1000,
        day: prevStart + (i % 300),
        cardId: card.id,
        deckId: card.deckId,
        type: i % 17 === 0 ? 1 : 2,
        duration: 8,
        del: 0,
      });
    }
    for (const card of cards) delete card._learned;

    return { decks, cards, reviews, cardTypes, sample: true };
  }

  function computeSample(year, today) {
    const y = year || new Date().getFullYear();
    const snap = buildSnapshot(y);
    const data = Stats.compute(snap, y, today || Stats.migakuToday());
    data.sample = true;
    data.years = [y, y - 1];
    return data;
  }

  // Fixture shaped like a real multi-language account: five languages, one bar
  // at 95%, Academy sentences with emphasis tags, long Spanish and French
  // sentences, and a 27-character deck name. No real study data.
  function buildRetestSnapshot(year) {
    year = year || new Date().getFullYear();
    const decks = [
      { id: 1, name: 'Mandarin Academy - Level 1', lang: 'zh', del: 0 },
      { id: 2, name: 'Core Japanese', lang: 'ja', del: 0 },
      { id: 3, name: 'Cantonese daily', lang: 'yue', del: 0 },
      { id: 4, name: 'Spanish reader', lang: 'es', del: 0 },
      { id: 5, name: 'French words', lang: 'fr', del: 0 },
      { id: 6, name: 'Mandarin sentences', lang: 'zh', del: 0 },
    ];
    const encoded = '~' + 'Rml4dHVyZUVuY29kZWRDb3Vyc2VGaWVsZE5vdFJlYWQ'.repeat(10);
    const cards = [];
    const specs = [
      [1, 4, '建议[jian4 yi4;n]', '老师的 <strong>建议</strong> 我们会考虑的。', encoded, 8],
      [1, 4, '设备[she4 bei4;n]', '这些 <strong>设备</strong> 很好买。', encoded, 28],
      [2, 1, '逆転勝ち', 'ぎゃくてんがち', '逆転勝ちを収めた。', 12],
      [3, 1, '得閒', 'dak1 haan4', '得閒飲茶。', 9],
      [4, 1, 'hablar', '', '¿Habla en serio o me está gastando una broma?', 14],
      [5, 1, 'meute', '', 'La meute a traversé la ville après Tchernobyl, et la phrase continue encore pour remplir toute la carte.', 22],
      [6, 1, '学习', 'xuéxí', '我每天学习中文。', 16],
    ];
    specs.forEach((spec, i) => {
      const sentence = spec[1] === 4 ? spec[3] : spec[4];
      cards.push({
        id: 2000 + i,
        deckId: spec[0],
        cardTypeId: spec[1],
        primaryField: spec[2],
        secondaryField: sentence,
        fields: spec[1] === 4 ? spec[4] : [spec[2], sentence, 'meaning', svgImage(spec[2], 20 + i * 18)].join('\u001f'),
        words: spec[2],
        interval: spec[5],
        failCount: 0,
        reviewCount: 0,
        del: 0,
      });
    });
    for (let i = 0; i < 920; i++) {
      const deck = decks[i % decks.length];
      cards.push({
        id: 3000 + i,
        deckId: deck.id,
        cardTypeId: 1,
        primaryField: '词' + i,
        secondaryField: '',
        fields: '',
        words: '',
        interval: 4,
        failCount: 0,
        reviewCount: 0,
        del: 0,
      });
    }
    const cardTypes = [
      { id: 4, lang: 'es', name: 'Course Word', del: 0, fields: [{ name: '', type: 'TEXT' }] },
      { id: 1, lang: 'zh', name: 'Migaku', del: 0, fields: [{ name: 'Word' }, { name: 'Sentence' }, { name: 'Translation' }] },
    ];
    // Japanese is 95% of the Mandarin bar. Academy is not the longest deck bar,
    // so the 27-character name has to stay inside a shorter fill.
    const langReviews = [
      [6, 1400],
      [1, 900],
      [2, 2185],
      [3, 900],
      [4, 700],
      [5, 640],
    ];
    const reviews = [];
    const start = Stats.dateToDay(new Date(year, 0, 1));
    let dayOffset = 0;
    let seq = 0;
    const learned = new Set();
    langReviews.forEach(([deckId, count]) => {
      const deckCards = cards.filter((card) => card.deckId === deckId);
      for (let i = 0; i < count; i++) {
        const card = deckCards[i % deckCards.length];
        const day = start + (dayOffset % 120);
        dayOffset += 1;
        const when = new Date(year, 0, 1 + (dayOffset % 120), 15, seq % 60, seq % 50);
        seq += 1;
        // 80% Pass, 12% Fail, 8% New, matching the recall overlap Jon saw.
        const bucket = seq % 100;
        let type = 2;
        if (bucket < 12) type = 1;
        else if (bucket < 20) type = 0;
        if (!learned.has(card.id)) learned.add(card.id);
        reviews.push({ id: when.getTime(), day, cardId: card.id, deckId, type, duration: 8, del: 0 });
        card.reviewCount += 1;
        if (type === 1) card.failCount += 1;
      }
    });
    // Nemesis and glow-up need repeated fails on the Academy cards.
    [[2000, 8, 1], [2001, 6, 1]].forEach(([cardId, n, deckId]) => {
      for (let i = 0; i < n; i++) {
        const when = new Date(year, 2, 3, 16, i, cardId % 50);
        reviews.push({ id: when.getTime(), day: start + 62, cardId, deckId, type: 1, duration: 8, del: 0 });
      }
    });
    cards[1].interval = 28;
    return { decks, cards, reviews, cardTypes, sample: true };
  }

  function computeRetest(year, today) {
    const y = year || new Date().getFullYear();
    const data = Stats.compute(buildRetestSnapshot(y), y, today || Stats.migakuToday());
    data.sample = true;
    data.years = [y];
    return data;
  }

  const api = { buildSnapshot, computeSample, buildRetestSnapshot, computeRetest };
  root.MigakuFlashbackSample = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
