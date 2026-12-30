/* Flashback for Migaku Memory — turn a read-only snapshot of the local SRS
 * database into the same AW_DATA contract the Anki player already consumes.
 *
 * Schema references (community tools + static notes, not a live Migaku account):
 *   IndexedDB "srs" / store "data" holds a gzip SQLite file.
 *   review.type: 0 = learn/new, 1 = fail, 2 = pass
 *   review.day: days since 2020-01-01 (Migaku study day, 4:00 rollover)
 *   review.id: epoch milliseconds
 *   review.duration: seconds. The study screen records elapsed seconds and stores at least 1.
 *   A counted review is del = 0, type 0/1/2 (LEARN/FAIL/PASS), and duration >= 1.
 *   card fields: primaryField, secondaryField, then fields split on U+001F
 *   Migaku syntax: surface[reading;pos], surface[lemma,pos], surface[$:pos]
 */
(function (root) {
  'use strict';

  const DAY0 = Date.UTC(2020, 0, 1);
  const WALL_SIZE = 18;
  // Study languages from the current study.migaku.com bundle (Rt / LXt).
  const LANG = {
    yue: 'Cantonese', en: 'English', fr: 'French', de: 'German', it: 'Italian',
    ja: 'Japanese', ko: 'Korean', zh: 'Mandarin', cmn: 'Mandarin',
    pt: 'Portuguese', es: 'Spanish', vi: 'Vietnamese',
  };
  const READING_LANGS = { ja: 1, zh: 1, cmn: 1, yue: 1 };

  const COPY = {
    yearIn: 'Your year in Migaku',
    personalityLead: 'Your Migaku personality is…',
    shareKicker: 'MY YEAR IN MIGAKU',
    sharePersonality: 'MY MIGAKU PERSONALITY',
    shareFooter: 'Flashback ✦ for Migaku Memory',
    failVerb: 'Fail',
    failStamp: 'FAIL',
    decksTitle: 'Your top decks',
    decksOne: 'Ride or die',
    topDeck: 'Top deck',
    unbreakable: 'Rain, holidays, bad days: none of it mattered. You opened Migaku anyway, and your calendar shows it.',
    explorer: 'One language was never going to be enough. You spread yourself across a whole map of decks.',
    explorerTrait: 'active decks',
    close: 'Close',
  };

  function langName(code) {
    if (!code) return 'Unknown';
    const key = String(code).toLowerCase();
    return LANG[key] || String(code).toUpperCase();
  }

  function showsReading(lang) {
    return !!READING_LANGS[String(lang || '').toLowerCase()];
  }

  function textDir(lang) {
    return /^(ar|he|fa|ur)$/i.test(String(lang || '')) ? 'rtl' : 'ltr';
  }

  function pad(n) { return String(n).padStart(2, '0'); }
  function isoDate(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }

  function dayToDate(day) {
    const utc = new Date(DAY0 + Number(day) * 86400000);
    return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
  }

  function dateToDay(d) {
    const utc = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.round((utc - DAY0) / 86400000);
  }

  // Migaku's study day rolls over at 04:00 local time.
  function migakuToday(now) {
    const t = now || new Date();
    return new Date(t.getTime() - 4 * 3600000);
  }

  function yearDays(year) {
    const jan1 = new Date(year, 0, 1);
    const dec31 = new Date(year, 11, 31);
    return { jan1, dec31, nDays: Math.round((dec31 - jan1) / 86400000) + 1, startDay: dateToDay(jan1), endDay: dateToDay(dec31) };
  }

  function idKey(value) {
    return value == null || value === '' ? '' : String(value);
  }

  function isDeleted(row) {
    const del = row && row.del;
    return !(del == null || del === false || del === 0 || del === '0');
  }

  // LEARN=0, FAIL=1, PASS=2. The study screen calls Scheduler.reviewCardId with
  // elapsed seconds, clamped to at least 1. Creation, reset, and import do not insert review rows.
  function isStudyReview(row) {
    if (!row || isDeleted(row)) return false;
    const typ = Number(row.type);
    if (typ !== 0 && typ !== 1 && typ !== 2) return false;
    const dur = Number(row.duration);
    return Number.isFinite(dur) && dur >= 1;
  }

  function normDeckName(name) {
    return String(name || 'Deck').replace(/\s+/g, ' ').trim() || 'Deck';
  }

  function deckGroups(decks, cards, typesById) {
    // Same name and language collapse to one deck, including old or deleted copies.
    const list = decks || [];
    const langOf = {};
    for (const d of list) langOf[idKey(d.id)] = String(d.lang || '').toLowerCase();
    for (const c of cards || []) {
      const id = idKey(c.deckId);
      if (langOf[id]) continue;
      const type = typesById && typesById[idKey(c.cardTypeId)];
      if (type && type.lang) langOf[id] = String(type.lang).toLowerCase();
    }
    const keyOf = {};
    const langsByName = new Map();
    for (const d of list) {
      const id = idKey(d.id);
      const name = normDeckName(d.name);
      const lang = langOf[id] || '';
      keyOf[id] = name + '\n' + lang;
      if (!langsByName.has(name)) langsByName.set(name, new Set());
      langsByName.get(name).add(lang);
    }
    const labelOf = {};
    for (const d of list) {
      const id = idKey(d.id);
      const name = normDeckName(d.name);
      const lang = langOf[id] || '';
      const key = keyOf[id];
      if (labelOf[key]) continue;
      const langs = langsByName.get(name) || new Set();
      if (langs.size > 1) labelOf[key] = name + ' · ' + langName(lang);
      else if (name.indexOf('::') >= 0) labelOf[key] = name.split('::').join(' › ');
      else labelOf[key] = name;
    }
    return { keyOf, labelOf, langOf };
  }

  function parsedFields(card) {
    const raw = card && card.fields;
    if (Array.isArray(raw)) return raw;
    if (typeof raw === 'string' && raw.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) { /* a truncated or plain field can start with a bracket */ }
    }
    if (typeof raw === 'string' && raw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return Object.keys(parsed).map((key) => parsed[key]);
      } catch (e) { /* not a field map */ }
    }
    if (raw) return String(raw).split('\u001f');
    return [];
  }

  function splitFields(card, cardType) {
    const extra = parsedFields(card);
    const typeFields = (cardType && cardType.fields) || [];
    // Migaku stores every field in `fields`, aligned with card_type.config.fields.
    // primaryField and secondaryField are copies of two of those values.
    if (extra.length && typeFields.length && extra.length === typeFields.length) return extra;
    if (extra.length && extra[0] === (card.primaryField || '') && extra.length > 2) return extra;
    return [card.primaryField || '', card.secondaryField || ''].concat(extra);
  }

  function fieldRole(name, type) {
    const n = String(name || '').toLowerCase();
    const kind = String(type || '').toUpperCase();
    if (kind === 'IMAGE' || type === 2 || type === '2' || /image|picture|photo|screenshot/.test(n)) return 'image';
    if (kind === 'AUDIO' || kind === 'AUDIO_LONG' || type === 3 || type === 4 || /audio|sound/.test(n)) return 'audio';
    if (/translated sentence|translat|definition|meaning|gloss|english|notes/.test(n)) return /definition/.test(n) ? 'definition' : 'meaning';
    if (/sent|example/.test(n)) return 'sentence';
    if (/read|kana|pinyin|jyutping|pronun|furigana/.test(n)) return 'reading';
    if (/word|expression|vocab|target/.test(n)) return 'word';
    return '';
  }

  function stripMarkup(s) {
    return tidyCardText(String(s || '')
      .replace(/\[sound:[^\]]*\]/g, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
      .replace(/<\/?[^>]+>/g, ' '));
  }

  function tidyCardText(s) {
    let text = String(s || '').replace(/\s+/g, ' ').trim();
    // Academy sentences wrap the target word in tags and leave spaces around it.
    // CJK does not use those spaces, so drop them beside Han, kana, and hangul.
    text = text.replace(/([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])\s+(?=[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])/g, '$1');
    text = text.replace(/\s+([，。！？、,.!?])/g, '$1');
    return text;
  }

  function richMarkup(s, lang) {
    const src = String(s || '')
      .replace(/\[sound:[^\]]*\]/g, '')
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    const parts = [];
    const re = /<\/?(strong|b|em)\b[^>]*>/gi;
    let last = 0;
    let m;
    while ((m = re.exec(src))) {
      if (m.index > last) parts.push({ text: src.slice(last, m.index) });
      const tag = m[1].toLowerCase();
      parts.push({ tag: m[0].charAt(1) === '/' ? '/' + tag : tag });
      last = m.index + m[0].length;
    }
    if (last < src.length) parts.push({ text: src.slice(last) });
    const html = parts.map((part) => {
      if (part.tag) return part.tag.charAt(0) === '/' ? '</' + part.tag.slice(1) + '>' : '<' + part.tag + '>';
      const plain = tidyCardText(String(part.text || '').replace(/<\/?[^>]+>/g, ' '));
      const lead = /^\s/.test(part.text) ? ' ' : '';
      const tail = /\s$/.test(part.text) ? ' ' : '';
      return lead + rubySyntax(plain, lang) + tail;
    }).join('');
    return html
      .replace(/([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])\s+/g, '$1')
      .replace(/\s+([\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af])/g, '$1');
  }

  function parseMaybeJson(value) {
    if (value && typeof value === 'object') return value;
    if (typeof value !== 'string') return null;
    let text = value.trim();
    if (!text) return null;
    if (text.charAt(0) !== '{' && text.charAt(0) !== '[') {
      try { text = decodeURIComponent(text); } catch (e) { /* keep the original */ }
    }
    if (text.charAt(0) !== '{' && text.charAt(0) !== '[' && /^[A-Za-z0-9+/=]+$/.test(text) && text.length > 24) {
      try { text = atob(text); } catch (e) { return null; }
    }
    if (text.charAt(0) !== '{' && text.charAt(0) !== '[') return null;
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  function meaningFromJson(value) {
    const parsed = parseMaybeJson(value);
    if (!parsed || typeof parsed !== 'object') return '';
    const preferred = [];
    const fallback = [];
    const take = (text, primary) => {
      const clean = String(text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (clean && /[A-Za-z]{3}/.test(clean)) (primary ? preferred : fallback).push(clean);
    };
    const walk = (node, depth) => {
      if (node == null || depth > 6) return;
      if (typeof node === 'string') return;
      if (Array.isArray(node)) { node.forEach((item) => walk(item, depth + 1)); return; }
      if (typeof node !== 'object') return;
      Object.keys(node).forEach((key) => {
        const child = node[key];
        // Course and mined blobs use several English keys. Match the key name
        // at any depth, including arrays of definition objects.
        if (/translat|meaning|gloss|english/i.test(key)) {
          if (typeof child === 'string') take(child, true);
          else walk(child, depth + 1);
        } else if (/definition/i.test(key)) {
          if (typeof child === 'string') take(child, false);
          else walk(child, depth + 1);
        } else walk(child, depth + 1);
      });
    };
    walk(parsed, 0);
    return preferred[0] || fallback[0] || '';
  }

  // Academy cards store card.fields as one unit-separator list. The study
  // renderer reads sentenceTranslation from index 2 and definitions from index 3.
  // A JSON array wrapper, when present, holds that same list in one string.
  function courseFieldList(card) {
    let raw = card && card.fields;
    if (Array.isArray(raw)) raw = raw.length === 1 ? raw[0] : raw.join('\u001f');
    raw = raw == null ? '' : String(raw);
    const trimmed = raw.trim();
    if (trimmed.charAt(0) === '[') {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) raw = parsed.length === 1 ? String(parsed[0] == null ? '' : parsed[0]) : parsed.map((item) => String(item == null ? '' : item)).join('\u001f');
      } catch (e) { /* the payload can start with a bracket */ }
    }
    if (raw.indexOf('\u001f') < 0) return null;
    return raw.split('\u001f');
  }

  function isCourseCard(card, cardType) {
    const name = (cardType && cardType.name) || '';
    if (/^course\b/i.test(name)) return true;
    const id = String((card && card.cardTypeId) || '');
    return !name && /^(1|2|3|4)$/.test(id);
  }

  function courseMeaning(parts) {
    if (!parts) return '';
    const translation = stripMarkup(parts[2] || '');
    if (translation && /[A-Za-z]{3}/.test(translation)) return translation;
    const literal = stripMarkup(parts[11] || '');
    if (literal && /[A-Za-z]{3}/.test(literal)) return literal;
    const definition = cleanDefinition(stripMarkup(parts[3] || ''));
    if (definition && /[A-Za-z]{3}/.test(definition)) return definition;
    for (const part of parts) {
      const found = meaningFromJson(part);
      if (found) return found;
    }
    return '';
  }

  function isNonText(value) {
    const v = String(value == null ? '' : value).trim();
    if (!v) return true;
    if (/^\[sound:/i.test(v) || /^r2:/i.test(v)) return true;
    if (/^(data:|blob:)/i.test(v)) return true;
    if (/^(https?:\/\/\S+)$/i.test(v) && /\.(png|jpe?g|gif|webp|svg|mp3|ogg|wav|m4a)(\?|$)/i.test(v)) return true;
    if ((v.startsWith('{') && v.endsWith('}')) || (v.startsWith('[') && /"/.test(v))) {
      try { JSON.parse(v); return true; } catch (e) { /* field text can start with a bracket */ }
    }
    const compact = v.replace(/\s+/g, '');
    const payload = compact.replace(/^[^A-Za-z0-9+/=]+/, '');
    if (payload.length >= 64 && /^[A-Za-z0-9+/=]+$/.test(payload) && payload.length / compact.length >= 0.8) return true;
    const letters = (v.match(/\p{L}/gu) || []).length;
    if (v.length >= 36 && letters / v.length < 0.4) return true;
    return false;
  }

  function looksEncoded(value) {
    const raw = Array.isArray(value) ? value.join('') : (value == null ? '' : String(value));
    const compact = raw.replace(/\s+/g, '');
    if (compact.length < 64) return false;
    if (isNonText(raw)) return true;
    const letters = (compact.match(/\p{L}/gu) || []).length;
    return letters / compact.length < 0.45;
  }

  function plainCourseText(card) {
    const word = looksEncoded(card.primaryField) ? '' : (card.primaryField || '');
    const sentence = looksEncoded(card.secondaryField) ? '' : (card.secondaryField || '');
    let reading = '';
    const words = card.words;
    if (words && !looksEncoded(words)) {
      const parsed = parseMaybeJson(words);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        reading = parsed.reading || parsed.kana || parsed.pinyin || parsed.pronunciation || '';
      } else if (typeof words === 'string' && words.indexOf('[') >= 0) {
        reading = words;
      }
    }
    return { word, sentence, reading: looksEncoded(reading) ? '' : reading };
  }

  // Bundle parser: word[syntax], optional leading ! to force the reading.
  // Korean also stores word:pos::$: and, inside brackets, lemma:pos::$:.
  function stripColonSyntax(text) {
    return String(text || '')
      .replace(/([^\s\[\]:]+):[A-Za-z]{1,12}::\$:[A-Za-z0-9_]*/g, '$1')
      .replace(/([^\s\[\]:]+)::\$:[A-Za-z0-9_]*/g, '$1')
      .replace(/:\$:[A-Za-z0-9_]*/g, '');
  }

  function parseAnnotation(inner) {
    let raw = String(inner || '').trim();
    let force = false;
    if (raw.charAt(0) === '!') { force = true; raw = raw.slice(1).trim(); }
    if (!raw || raw.indexOf('$:') === 0) return { reading: '', pos: raw.replace(/^\$:/, ''), force };
    const colon = raw.match(/^([^:\]]+):([A-Za-z]{1,12})::\$:([A-Za-z0-9_]*)$/);
    if (colon) return { reading: '', pos: colon[2], force };
    let reading = raw;
    let pos = '';
    const semi = raw.indexOf(';');
    if (semi >= 0) {
      reading = raw.slice(0, semi);
      pos = raw.slice(semi + 1);
    }
    const comma = reading.indexOf(',');
    if (comma >= 0) {
      pos = reading.slice(comma + 1) + (pos ? ';' + pos : '');
      reading = reading.slice(0, comma);
    }
    if (/::\$:|:[A-Za-z]{1,12}$/.test(reading)) reading = '';
    return { reading: reading.trim(), pos: pos.trim(), force };
  }

  const TONE = {
    a: 'aāáǎà', e: 'eēéěè', i: 'iīíǐì', o: 'oōóǒò', u: 'uūúǔù', ü: 'üǖǘǚǜ',
  };

  function toneSyllable(syllable) {
    let raw = String(syllable || '');
    if (/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/.test(raw)) return raw;
    raw = raw.replace(/u:/gi, 'ü').replace(/v/g, 'ü').replace(/V/g, 'Ü');
    const m = raw.match(/^([^0-9]*?)([1-5])$/);
    if (!m) return raw;
    const body = m[1];
    const tone = Number(m[2]);
    if (!body || tone === 5) return body;
    const lower = body.toLowerCase();
    let idx = -1;
    if (/[ae]/.test(lower)) idx = lower.search(/[ae]/);
    else if (lower.indexOf('ou') >= 0) idx = lower.indexOf('o');
    else {
      for (let i = lower.length - 1; i >= 0; i--) {
        if ('iouü'.indexOf(lower[i]) >= 0) { idx = i; break; }
      }
    }
    if (idx < 0) return body;
    const ch = body.charAt(idx);
    const row = TONE[ch.toLowerCase()];
    if (!row) return body;
    const marked = ch === ch.toUpperCase() && ch !== ch.toLowerCase() ? row.charAt(tone).toUpperCase() : row.charAt(tone);
    return body.slice(0, idx) + marked + body.slice(idx + 1);
  }

  function tonePinyin(reading) {
    // Migaku stores citation tone numbers. oJ only adds marks; it does not apply sandhi.
    const spaced = String(reading || '').replace(/([A-Za-züÜvV:]+)([1-5])(?=[A-Za-züÜvV])/g, '$1$2 ');
    return spaced.split(/(\s+)/).map((part) => /\s/.test(part) ? part : toneSyllable(part)).join('');
  }

  function displayReading(reading, lang) {
    const code = String(lang || '').toLowerCase();
    if (code === 'zh' || code === 'cmn') return tonePinyin(reading);
    return reading;
  }

  function cleanDefinition(text) {
    let s = String(text || '');
    s = s.replace(/【[^】]*】/g, ' ');
    s = s.replace(/[★☆✦✧✩✪]+/g, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/^(?:[A-Za-züÜāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]*[0-9āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ][A-Za-züÜ0-9:]*\s+)+(?=\d+[\.、]|[A-Za-z])/, '');
    const sense = s.match(/(?:^|\s)\d+[\.、]\s*(.+?)(?=\s+\d+[\.、]|$)/);
    if (sense) s = sense[1];
    s = s.split(/\s*[\/／]\s*/)[0];
    return s.replace(/\s+/g, ' ').trim();
  }

  function syntaxTokens(text) {
    const src = stripColonSyntax(String(text || '').replace(/\{([^{}]*)\}/g, '$1'));
    const tokens = [];
    const re = /([^\[\]]+)\[([^\]]*)\]/g;
    let last = 0;
    let m;
    while ((m = re.exec(src))) {
      if (m.index > last) tokens.push({ surface: src.slice(last, m.index), reading: '' });
      const chunk = m[1];
      const word = chunk.match(/^(.*?)(\S+)$/);
      if (word && word[1]) tokens.push({ surface: word[1], reading: '' });
      const parsed = parseAnnotation(m[2]);
      tokens.push({ surface: word ? word[2] : chunk, reading: parsed.reading, force: parsed.force });
      last = m.index + m[0].length;
    }
    if (last < src.length) tokens.push({ surface: src.slice(last), reading: '' });
    return tokens;
  }

  function plainSyntax(text) {
    return stripColonSyntax(syntaxTokens(text).map((t) => t.surface).join('')).replace(/\[\$:[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  }

  function rubySyntax(text, lang) {
    const tokens = syntaxTokens(text);
    const code = String(lang || '').toLowerCase();
    return tokens.map((t) => {
      const surface = t.surface;
      let reading = t.reading;
      const allow = showsReading(code) || (!code && /[\u3040-\u30ff\u3400-\u9fff]/.test(surface));
      if (!allow || !reading || (!t.force && reading === surface.trim())) return escapeHtml(surface);
      if (/[\uac00-\ud7af]/.test(surface) && code === 'ko') return escapeHtml(surface);
      reading = displayReading(reading, code);
      const lead = surface.match(/^\s*/)[0];
      const tail = surface.match(/\s*$/)[0];
      const core = surface.trim();
      if (!core) return escapeHtml(surface);
      return escapeHtml(lead) + '<ruby>' + escapeHtml(core) + '<rt>' + escapeHtml(reading) + '</rt></ruby>' + escapeHtml(tail);
    }).join('');
  }

  function cleanField(value, lang, ruby) {
    const jsonMeaning = meaningFromJson(value);
    if (jsonMeaning) value = jsonMeaning;
    else if (isNonText(value)) return '';
    const raw = Array.isArray(value) ? value.join(' ') : value;
    const text = stripMarkup(raw);
    if (!text || isNonText(text)) return '';
    return ruby ? richMarkup(raw, lang) : plainSyntax(text);
  }

  function looksLikeImage(value, type) {
    if (type === 2 || type === '2' || String(type || '').toUpperCase() === 'IMAGE') return true;
    const v = String(value || '');
    return /^(https?:|data:image|blob:|r2:)/i.test(v) || /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(v) || /<img\b/i.test(v);
  }

  function imageSrc(value) {
    const v = String(value || '').trim();
    const m = v.match(/<img\b[^>]*\bsrc=["']([^"']+)["']/i);
    if (m) return m[1];
    if (/^(https?:|data:image|blob:)/i.test(v)) return v;
    return '';
  }

  const CARD_CSS = `
    .aw-body{background:#fff;color:#1a1228;font-family:"Segoe UI","Noto Sans","Noto Sans JP","Noto Sans SC","Noto Sans TC","Noto Sans KR",sans-serif;padding:18px 16px;text-align:center}
    .mgk-card{unicode-bidi:plaintext;padding-bottom:54px}
    .mgk-sent strong,.mgk-sent b,.mgk-word strong,.mgk-word b{font-weight:800;color:#6d28d9}
    .mgk-sent em,.mgk-word em{font-style:italic}
    .mgk-card[lang=ja]{font-family:"Noto Sans JP","Hiragino Sans","Yu Gothic",sans-serif;line-break:strict}
    .mgk-card[lang=zh],.mgk-card[lang=cmn]{font-family:"Noto Sans SC","PingFang SC","Noto Sans JP",sans-serif;line-break:strict}
    .mgk-card[lang=yue]{font-family:"Noto Sans TC","PingFang TC","Noto Sans JP",sans-serif;line-break:strict}
    .mgk-card[lang=ko]{font-family:"Noto Sans KR","Apple SD Gothic Neo",sans-serif;word-break:keep-all}
    .mgk-card[dir=rtl]{direction:rtl;text-align:center}
    .mgk-kicker{font:700 11px/1 sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#7c3aed;margin-bottom:8px}
    .mgk-word{font:800 34px/1.7 sans-serif;margin:10px 0 6px;padding-top:.35em}
    .mgk-read{font:500 18px/1.35 sans-serif;color:#5b5270;margin-bottom:8px}
    .mgk-sent{font:500 20px/1.55 sans-serif;margin:10px 0;color:#241833}
    .mgk-word,.mgk-read,.mgk-sent,.mgk-tr{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;text-overflow:ellipsis}
    .mgk-word{-webkit-line-clamp:3}
    .mgk-read{-webkit-line-clamp:2}
    .mgk-sent{-webkit-line-clamp:3}
    .mgk-tr{-webkit-line-clamp:3}
    .mgk-word ruby,.mgk-sent ruby{ruby-position:over}
    .mgk-word ruby rt,.mgk-sent ruby rt{font-size:.48em;font-weight:600;line-height:1.15;color:#5b5270;padding-bottom:.15em}
    .mgk-tr{font:500 18px/1.4 sans-serif;color:#3d3550;margin-top:8px}
    .mgk-img{display:block;max-width:100%;max-height:120px;margin:8px auto;border-radius:10px;object-fit:cover}
  `;

  function renderCard(card, deckName, lang, cardType) {
    let values = splitFields(card, cardType);
    const fields = (cardType && cardType.fields) || [];
    let aligned = fields.length > 0 && fields.length === values.length;
    const course = isCourseCard(card, cardType);
    const encodedCourse = course && (looksEncoded(card.fields) || values.some(looksEncoded));
    const courseParts = course && !encodedCourse ? courseFieldList(card) : null;
    if (encodedCourse) {
      const plain = plainCourseText(card);
      values = [plain.word, plain.reading, plain.sentence, ''];
      aligned = false;
    } else if (courseParts) {
      const pronunciation = /^(2|3)$/.test(String(card.cardTypeId || '')) || /pronun/i.test((cardType && cardType.name) || '');
      values = [
        courseParts[0] || card.primaryField || '',
        pronunciation ? '' : (courseParts[1] || card.secondaryField || ''),
        courseMeaning(courseParts),
        courseParts[3] || '',
      ];
      aligned = false;
    } else {
      const courseBlob = values.length === 1 && !looksEncoded(values[0]) ? parseMaybeJson(values[0]) : null;
      if (courseBlob && typeof courseBlob === 'object') {
        const found = meaningFromJson(courseBlob);
        if (found || courseBlob.targetWord || courseBlob.sentence) {
          values = [
            courseBlob.targetWord || courseBlob.sentence || card.primaryField || '',
            courseBlob.sentence || card.secondaryField || '',
            found,
            '',
          ];
          aligned = false;
        }
      }
    }
    let word = '';
    let wordHtml = '';
    let reading = '';
    let sentence = '';
    let sentenceHtml = '';
    let translation = '';
    let definition = '';
    let image = '';
    if (encodedCourse) {
      const plain = plainCourseText(card);
      word = plainSyntax(plain.word);
      wordHtml = rubySyntax(plain.word, lang);
      if (plain.reading && plain.reading !== plain.word) reading = displayReading(plainSyntax(plain.reading) || plain.reading, lang);
      sentence = plainSyntax(stripMarkup(plain.sentence));
      sentenceHtml = richMarkup(plain.sentence, lang);
    } else if (courseParts) {
      word = plainSyntax(courseParts[0] || card.primaryField || '');
      wordHtml = rubySyntax(courseParts[0] || card.primaryField || '', lang);
      const pronunciation = /^(2|3)$/.test(String(card.cardTypeId || '')) || /pronun/i.test((cardType && cardType.name) || '');
      if (!pronunciation) {
        sentence = plainSyntax(stripMarkup(courseParts[1] || ''));
        sentenceHtml = richMarkup(courseParts[1] || '', lang);
      }
      translation = courseMeaning(courseParts);
    }
    values.forEach((raw, i) => {
      if (courseParts || encodedCourse) return;
      if (looksEncoded(raw)) return;
      const meta = aligned ? fields[i] : null;
      const type = meta && (meta.type || meta.role);
      const name = (meta && (meta.name || meta.label || meta.role)) || '';
      const role = fieldRole(name, type);
      if (role === 'image' || looksLikeImage(raw, type)) {
        const src = imageSrc(raw);
        if (src && /^(https?:|data:image|blob:)/i.test(src)) image = src;
        return;
      }
      if (role === 'audio') return;
      const text = cleanField(raw, lang, false);
      const html = cleanField(raw, lang, true);
      if (!text) return;
      if (role === 'definition') {
        if (!definition) definition = cleanDefinition(text) || text;
        return;
      }
      if (role === 'meaning') {
        if (!translation) translation = cleanDefinition(text) || text;
        return;
      }
      if (role === 'sentence') {
        if (!sentence) { sentence = text; sentenceHtml = html; }
        return;
      }
      if (role === 'reading') {
        if (!reading && text !== word) reading = displayReading(text, lang);
        return;
      }
      if (role === 'word' || !word) {
        if (!word) { word = text; wordHtml = html; }
        else if (!sentence) { sentence = text; sentenceHtml = html; }
        return;
      }
      if (!reading && text !== word && text.length < 40 && !/\s/.test(text)) reading = text;
      else if (!sentence) { sentence = text; sentenceHtml = html; }
      else if (!translation) translation = cleanDefinition(text) || text;
    });
    if (reading) reading = displayReading(reading, lang);
    if (reading && (reading === sentence || reading === word)) reading = '';
    if (!showsReading(lang)) reading = '';
    if (wordHtml && wordHtml.indexOf('<ruby>') >= 0) reading = '';
    const meaning = values.map((raw, i) => {
      const meta = aligned ? fields[i] : null;
      if (meta && fieldRole(meta.name, meta.type) === 'audio') return '';
      if (meta && fieldRole(meta.name, meta.type) === 'image') return '';
      if (looksEncoded(raw)) return '';
      return cleanDefinition(cleanField(raw, lang, false));
    }).find((text) => text && /[A-Za-z]{3}/.test(text) && text !== word && text !== sentence);
    if ((!translation || translation === sentence || !/[A-Za-z]{3}/.test(translation)) && meaning) translation = meaning;
    if (definition && /[A-Za-z]{3}/.test(definition)) translation = definition;
    if (translation === sentence || translation === word) translation = '';
    if (!translation) {
      const blob = values.map((raw) => looksEncoded(raw) ? '' : meaningFromJson(raw)).find((text) => text && /[A-Za-z]{3}/.test(text));
      const fromWords = meaningFromJson(card.words);
      const picked = blob || fromWords;
      if (picked) translation = cleanDefinition(picked) || picked;
    }
    if (!word && sentence) { word = sentence; wordHtml = sentenceHtml; sentence = ''; }
    if (!word) return null;
    const img = image ? `<img class="mgk-img" alt="" src="${image.replace(/"/g, '')}">` : '';
    const dir = textDir(lang);
    const open = `<div class="mgk-card" lang="${escapeHtml(lang || '')}" dir="${dir}">`;
    const body = `<div class="mgk-kicker">${escapeHtml(langName(lang))}</div><div class="mgk-word">${wordHtml || escapeHtml(word)}</div>${reading ? `<div class="mgk-read">${escapeHtml(reading)}</div>` : ''}${sentence && sentence !== word ? `<div class="mgk-sent">${sentenceHtml || escapeHtml(sentence)}</div>` : ''}${img}`;
    const q = `${open}${body}</div>`;
    // The answer adds the meaning. With no meaning, add the deck and fail count so the two sides differ.
    const fallback = [deckName || '', (Number(card.failCount) || 0) > 0 ? 'Failed ' + (Number(card.failCount) || 0) + '×' : ''].filter(Boolean).join(' · ');
    const a = `${open}${body}${translation ? `<div class="mgk-tr">${escapeHtml(translation)}</div>` : (fallback ? `<div class="mgk-tr">${escapeHtml(fallback)}</div>` : '')}</div>`;
    return {
      cid: card.id,
      q, a, css: CARD_CSS, ord: 0,
      deck: deckName || langName(lang),
      ivl: Math.round(Number(card.interval) || 0),
      lapses: Number(card.failCount) || 0,
      reps: Number(card.reviewCount) || 0,
      lang: lang || '',
    };
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function yearsFromReviews(reviews) {
    const years = new Set();
    for (const r of reviews) {
      if (!isStudyReview(r)) continue;
      const d = dayToDate(r.day);
      years.add(d.getFullYear());
    }
    return Array.from(years).sort((a, b) => b - a);
  }

  function compute(snapshot, year, today) {
    today = today || migakuToday();
    const { jan1, dec31, nDays, startDay, endDay } = yearDays(year);
    const lastDay = today < dec31 ? today : dec31;
    const daysElapsed = Math.max(1, Math.round((lastDay - jan1) / 86400000) + 1);
    const lastDayNum = dateToDay(lastDay);

    const decksById = {};
    for (const d of snapshot.decks || []) decksById[idKey(d.id)] = d;
    const cardsById = {};
    // Keep deleted cards too: their reviews still belong in the year, and the
    // card text is what the card slides render.
    for (const c of snapshot.cards || []) cardsById[idKey(c.id)] = c;
    const typesById = {};
    for (const t of snapshot.cardTypes || []) typesById[idKey(t.id)] = t;

    const groups = deckGroups(snapshot.decks, snapshot.cards, typesById);
    const rows = (snapshot.reviews || []).filter((r) => isStudyReview(r) && r.day >= startDay && r.day <= Math.min(endDay, lastDayNum));
    const base = {
      year,
      rangeStart: isoDate(jan1),
      rangeEnd: isoDate(lastDay),
      partial: lastDay < dec31,
      today: isoDate(today),
      nDays,
      daysElapsed,
      jan1Weekday: (jan1.getDay() + 6) % 7,
      copy: COPY,
      buttonNames: ['Fail', 'Pass', 'New'],
      buttonColors: ['#ff4d6d', '#3ddc97', '#4cc9f0'],
    };
    if (!rows.length) {
      base.empty = true;
      return base;
    }

    const daily = new Array(nDays).fill(0);
    const hours = new Array(24).fill(0);
    const weekdays = new Array(7).fill(0);
    const months = new Array(12).fill(0);
    const buttons = [0, 0, 0];
    let totalSec = 0;
    let graded = 0, passed = 0;
    const perCard = new Map();
    const failCard = new Map();
    const deckCnt = new Map();
    const deckSec = new Map();
    const langCnt = new Map();
    const langSec = new Map();
    const firstLearn = new Map();

    for (const r of rows) {
      const dayDate = dayToDate(r.day);
      const idx = Math.round((dayDate - jan1) / 86400000);
      if (idx >= 0 && idx < nDays) daily[idx] += 1;
      const when = new Date(Number(r.id));
      const hour = Number.isFinite(when.getTime()) && when.getFullYear() > 2018 ? when.getHours() : 12;
      hours[hour] += 1;
      weekdays[(dayDate.getDay() + 6) % 7] += 1;
      months[dayDate.getMonth()] += 1;
      const typ = Number(r.type);
      if (typ === 1) buttons[0] += 1;
      else if (typ === 2) buttons[1] += 1;
      else buttons[2] += 1;
      const sec = Math.max(0, Number(r.duration) || 0);
      totalSec += sec;
      perCard.set(r.cardId, (perCard.get(r.cardId) || 0) + 1);
      if (typ === 1) failCard.set(r.cardId, (failCard.get(r.cardId) || 0) + 1);
      if (typ === 1 || typ === 2) {
        graded += 1;
        if (typ === 2) passed += 1;
      }
      if (typ === 0) {
        const prev = firstLearn.get(r.cardId);
        if (prev == null || r.day < prev.day || (r.day === prev.day && r.id < prev.id)) firstLearn.set(r.cardId, r);
      }
      const card = cardsById[idKey(r.cardId)];
      const deckId = idKey(r.deckId) || (card ? idKey(card.deckId) : '');
      const deck = deckId ? decksById[deckId] : null;
      const typeLang = card && typesById[idKey(card.cardTypeId)] ? typesById[idKey(card.cardTypeId)].lang : '';
      if (deck) {
        const key = groups.keyOf[idKey(deck.id)] || idKey(deck.id);
        deckCnt.set(key, (deckCnt.get(key) || 0) + 1);
        deckSec.set(key, (deckSec.get(key) || 0) + sec);
        const ln = langName(deck.lang || typeLang);
        langCnt.set(ln, (langCnt.get(ln) || 0) + 1);
        langSec.set(ln, (langSec.get(ln) || 0) + sec);
      } else {
        const ln = langName(typeLang) || 'Other';
        const key = 'lang:' + ln;
        deckCnt.set(key, (deckCnt.get(key) || 0) + 1);
        deckSec.set(key, (deckSec.get(key) || 0) + sec);
        langCnt.set(ln, (langCnt.get(ln) || 0) + 1);
        langSec.set(ln, (langSec.get(ln) || 0) + sec);
      }
    }

    const total = rows.length;
    for (let i = daysElapsed; i < nDays; i++) daily[i] = -1;

    const study = new Set();
    for (const r of snapshot.reviews || []) {
      if (isStudyReview(r)) study.add(r.day);
    }
    function runAround(day) {
      let a = day, b = day;
      while (study.has(a - 1)) a -= 1;
      const todayNum = dateToDay(today);
      while (study.has(b + 1) && b + 1 <= todayNum) b += 1;
      return [a, b];
    }
    let longest = 0, best = null;
    let k = 0;
    while (k < daysElapsed) {
      if (daily[k] > 0) {
        const dayNum = startDay + k;
        const [a, b] = runAround(dayNum);
        const n = b - a + 1;
        if (n > longest) { longest = n; best = [a, b]; }
        k = (b - startDay) + 1;
      } else k += 1;
    }
    let current = 0;
    const todayNum = dateToDay(today);
    const anchor = study.has(todayNum) ? todayNum : todayNum - 1;
    if (study.has(anchor)) {
      const [a, b] = runAround(anchor);
      if (a <= endDay && b >= startDay) current = b - a + 1;
    }
    const streak = best ? {
      longest,
      start: isoDate(dayToDate(best[0])),
      end: isoDate(dayToDate(best[1])),
      startIdx: Math.max(0, best[0] - startDay),
      endIdx: Math.min(daysElapsed - 1, best[1] - startDay),
      startsBefore: best[0] < startDay,
      endsAfter: best[1] > endDay,
      current,
    } : { longest: 0, start: null, end: null, startIdx: null, endIdx: null, current };

    const daysStudied = daily.filter((v) => v > 0).length;
    let busiestIdx = 0;
    for (let i = 1; i < nDays; i++) if (daily[i] > daily[busiestIdx]) busiestIdx = i;
    const busiest = { date: isoDate(new Date(year, 0, 1 + busiestIdx)), idx: busiestIdx, count: Math.max(0, daily[busiestIdx]) };

    const decks = Array.from(deckCnt.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([id, n]) => ({
      name: id.indexOf('lang:') === 0 ? id.slice(5) : (groups.labelOf[id] || id.split('\n')[0] || 'Other'),
      reviews: n,
      seconds: Math.round(deckSec.get(id) || 0),
    }));
    const languages = Array.from(langCnt.entries()).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({
      name, reviews: n, seconds: Math.round(langSec.get(name) || 0),
    }));
    const decksActive = Array.from(deckCnt.values()).filter((n) => n >= 100).length;

    // New cards: first learn review of the card falls in this year.
    const firstEver = new Map();
    for (const r of snapshot.reviews || []) {
      if (!isStudyReview(r)) continue;
      const prev = firstEver.get(r.cardId);
      if (!prev || r.day < prev.day || (r.day === prev.day && r.id < prev.id)) firstEver.set(r.cardId, r);
    }
    const newIds = [];
    for (const [cid, r] of firstEver) {
      if (r.day >= startDay && r.day <= Math.min(endDay, lastDayNum)) newIds.push([cid, r]);
    }
    // If the log has no earlier history, fall back to learn reviews (type 0) in this year.
    if (!newIds.length) {
      const seenLearn = new Set();
      for (const r of rows) {
        if (Number(r.type) === 0 && !seenLearn.has(r.cardId)) {
          seenLearn.add(r.cardId);
          newIds.push([r.cardId, r]);
        }
      }
    }
    newIds.sort((a, b) => a[1].day - b[1].day || a[1].id - b[1].id);

    const prevStart = dateToDay(new Date(year - 1, 0, 1));
    const prevEnd = dateToDay(new Date(year - 1, 11, 31));
    let prevReviews = 0;
    for (const r of snapshot.reviews || []) if (isStudyReview(r) && r.day >= prevStart && r.day <= prevEnd) prevReviews += 1;

    const cardsOut = {};
    function deckOf(card) {
      const d = card && decksById[idKey(card.deckId)];
      const type = card && typesById[idKey(card.cardTypeId)];
      return d || { name: 'Deck', lang: (type && type.lang) || '' };
    }
    function rendered(cid) {
      const card = cardsById[idKey(cid)];
      if (!card) return null;
      const d = deckOf(card);
      let label = groups.labelOf[groups.keyOf[idKey(d.id)]] || d.name;
      if (/^[a-z]{2,3}$/i.test(String(label || '').trim())) label = langName(label) || label;
      const type = typesById[idKey(card.cardTypeId)];
      const course = isCourseCard(card, type);
      const lang = d.lang || (!course && type && type.lang) || '';
      const fails = failCard.get(cid);
      const view = fails == null ? card : Object.assign({}, card, { failCount: fails });
      return renderCard(view, label, lang, type);
    }

    let first = null, firstWasNew = false;
    for (const [cid, r] of newIds) {
      if (cardsById[idKey(cid)]) { first = [cid, r]; firstWasNew = true; break; }
    }
    if (!first) {
      const ordered = rows.slice().sort((a, b) => a.day - b.day || a.id - b.id);
      for (const r of ordered) if (cardsById[idKey(r.cardId)]) { first = [r.cardId, r]; break; }
    }
    if (first) {
      const shot = rendered(first[0]);
      if (shot) {
        shot.date = isoDate(dayToDate(first[1].day));
        shot.wasNew = firstWasNew;
        cardsOut.first = shot;
      }
    }

    let nemesisCid = null;
    const failRank = Array.from(failCard.entries()).sort((a, b) => b[1] - a[1]);
    for (const [cid, n] of failRank.slice(0, 12)) {
      if (n < 3 || !cardsById[idKey(cid)]) continue;
      const shot = rendered(cid);
      if (shot) {
        shot.again = n;
        shot.reviews = perCard.get(cid) || n;
        cardsOut.nemesis = shot;
        nemesisCid = cid;
        break;
      }
    }

    let glow = null;
    for (const [cid, n] of failCard) {
      if (n < 3 || !cardsById[idKey(cid)] || idKey(cid) === idKey(nemesisCid)) continue;
      const card = cardsById[idKey(cid)];
      const ivl = Number(card.interval) || 0;
      if (ivl < 21) continue;
      const score = n * Math.sqrt(ivl);
      if (!glow || score > glow.score) glow = { score, cid, n };
    }
    if (glow) {
      const shot = rendered(glow.cid);
      if (shot) { shot.again = glow.n; cardsOut.glowup = shot; }
    }

    const seen = Array.from(perCard.keys()).filter((cid) => cardsById[idKey(cid)]);
    const rng = mulberry32(year * 7919 + seen.length);
    const wall = [];
    for (const cid of seen) {
      const shot = rendered(cid);
      if (!shot) continue;
      const html = shot.q;
      const hasImg = /<img\b/i.test(html);
      const hasSent = /mgk-sent/.test(html);
      wall.push({ score: (hasImg ? 4 : 0) + (hasSent ? 2 : 0) + rng(), item: { html, css: shot.css, ord: 0, deck: shot.deck } });
    }
    wall.sort((a, b) => b.score - a.score);
    cardsOut.wall = wall.slice(0, WALL_SIZE).map((w) => w.item);

    const passRate = total ? 1 - buttons[0] / total : 0;
    base.empty = false;
    base.totals = {
      reviews: total,
      seconds: Math.round(totalSec),
      daysStudied,
      newCards: newIds.length,
      uniqueCards: seen.length,
      retention: graded >= 20 ? passed / graded : null,
      passRate,
      avgPerDay: total / daysElapsed,
      avgPerStudyDay: total / Math.max(1, daysStudied),
      prevYearReviews: prevReviews,
      decksActive,
    };
    base.daily = daily;
    base.hours = hours;
    base.weekdays = weekdays;
    base.months = months;
    base.buttons = buttons;
    base.streak = streak;
    base.busiest = busiest;
    base.decks = decks;
    base.languages = languages;
    base.cards = cardsOut;
    return base;
  }

  const api = { compute, yearsFromReviews, dayToDate, dateToDay, migakuToday, langName, COPY, renderCard, isStudyReview, plainSyntax, rubySyntax, tonePinyin, cleanDefinition, stripColonSyntax, deckGroups };
  root.MigakuFlashbackStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
