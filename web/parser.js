/*
 * RoadVaani parser
 * Turns a spoken sentence (English, Hindi, Kannada, Tamil, Telugu, or any mix,
 * in native script or romanized) into a structured report. Pure functions, no
 * DOM, so it runs in the browser (window.RVParser) and in Node (tests).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RVParser = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BCP47 = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', ta: 'ta-IN', te: 'te-IN' };

  // ---------- keyword tables (many spellings on purpose: accents + romanization) ----------
  const HAZARD_WORDS = {
    pothole: [
      'pothole', 'potholes', 'pot hole', 'pit', 'hole', 'gaddha', 'gadda', 'gadha', 'gaddhe',
      'khadda', 'khaddha', 'gadda', 'गड्ढा', 'गड्ढे', 'गढ्ढा', 'गड्डा', 'खड्डा',
      'गड्ढ', 'गड्ड', 'गद्द', 'गढ़', 'गड़ा', 'गड़े','गढ्ढ', 'गड्‍ढ', 'खड्ड', 'खड्ढ', 'गडढ', 'गड्ढ़', 'गाड्डा', 'पॉटहोल',
      'ಗುಂಡಿ', 'gundi', 'குழி', 'kuzhi', 'kuli', 'గుంత', 'gunta', 'gundlu'
    ],
    streetlight: [
      'streetlight', 'streetlights', 'street light', 'street lights', 'streetlamp', 'street lamp',
      'light', 'lights', 'lamp', 'batti', 'bati', 'बत्ती', 'लाइट', 'लैंप',
      'ದೀಪ', 'deepa', 'dipa', 'ಲೈಟ್', 'விளக்கு', 'vilakku', 'లైట్', 'దీపం', 'deepam', 'divvi'
    ],
    garbage: [
      'garbage', 'trash', 'rubbish', 'waste', 'dump', 'dumping', 'kachra', 'kachara', 'kooda',
      'कचरा', 'कूड़ा', 'ಕಸ', 'kasa', 'குப்பை', 'kuppai', 'చెత్త', 'chetta'
    ],
    water: [
      'water', 'waterlogging', 'water logging', 'waterlogged', 'flood', 'flooded', 'flooding',
      'paani', 'pani', 'jalbharav', 'jal bharav', 'पानी', 'जलभराव', 'जल भराव',
      'ನೀರು', 'neeru', 'neru', 'தண்ணீர்', 'thanni', 'thanneer', 'నీరు', 'neellu', 'నీళ్లు'
    ],
    brokenroad: [
      'broken', 'crack', 'cracked', 'damaged', 'sunken', 'cave in', 'road kharab', 'sadak kharab',
      'road damaged', 'road bad', 'tuta', 'tooti', 'toota', 'टूटी', 'टूटा', 'दरार', 'सड़क खराब',
      'ಒಡೆದ', 'odeda', 'உடைந்த', 'பழுது', 'పగిలిన', 'pagilina', 'dhansi', 'धंसी'
    ]
  };

  const SEVERITY_WORDS = {
    severe: [
      'deep', 'very', 'severe', 'dangerous', 'serious', 'gehra', 'gehri', 'gahra', 'गहरा', 'गहरी',
      'बहुत', 'bahut', 'khatarnak', 'खतरनाक', 'ತುಂಬಾ', 'tumba', 'thumba', 'ಆಳ', 'aala',
      'ஆழ', 'aazhamana', 'ஆபத்து', 'romba', 'ரொம்ப', 'లోతు', 'lothu', 'చాలా', 'chala', 'ప్రమాదకర'
    ],
    big: [
      'big', 'large', 'huge', 'wide', 'bada', 'badi', 'बड़ा', 'बड़ी', 'बडा', 'ದೊಡ್ಡ', 'dodda',
      'பெரிய', 'periya', 'పెద్ద', 'pedda'
    ],
    small: [
      'small', 'little', 'tiny', 'minor', 'chota', 'chhota', 'choti', 'छोटा', 'छोटी', 'ಚಿಕ್ಕ',
      'chikka', 'சிறிய', 'சின்ன', 'chinna', 'చిన్న'
    ]
  };

  const YES_WORDS = [
    'yes', 'yeah', 'yep', 'yup', 'ok', 'okay', 'send', 'sure', 'correct', 'right',
    'haan', 'haa', 'han', 'ha', 'haanji', 'ji', 'theek', 'thik', 'bhejo',
    'हाँ', 'हां', 'हा', 'जी', 'ठीक', 'भेजो', 'ಹೌದು', 'houdu', 'howdu', 'ಸರಿ', 'sari', 'ಹೂಂ',
    'ஆம்', 'aam', 'ama', 'சரி', 'అవును', 'avunu', 'avuna'
  ];
  const NO_WORDS = [
    'no', 'nope', 'cancel', 'stop', 'wrong', 'nahi', 'nahin', 'nai', 'नहीं', 'नही', 'नहि', 'रद्द',
    'ಇಲ್ಲ', 'illa', 'ಬೇಡ', 'beda', 'இல்லை', 'illai', 'வேண்டாம்', 'vendam', 'లేదు', 'ledu', 'వద్దు', 'vaddu'
  ];

  const PLATE_TRIGGERS = [
    'violation', 'challan', 'chalan', 'challen', 'number plate', 'numberplate',
    'उल्लंघन', 'चालान', 'ಉಲ್ಲಂಘನೆ', 'மீறல்', 'ఉల్లంఘన'
  ];

  // Romanized markers used only to guess the reply language when text is in Latin script.
  const ROMAN_MARKERS = {
    hi: ['hai', 'hain', 'ke', 'paas', 'pass', 'bada', 'badi', 'gaddha', 'gadda', 'kharab', 'nahi', 'nahin',
      'haan', 'bahut', 'kachra', 'paani', 'sadak', 'mein', 'yahan', 'yaha', 'chota', 'gehra', 'batti', 'hua', 'ho'],
    kn: ['ide', 'illa', 'tumba', 'gundi', 'hattira', 'illi', 'odeda', 'beda', 'houdu', 'dodda', 'chikka',
      'neeru', 'kasa', 'rasthe', 'aagide'],
    ta: ['irukku', 'irukkuthu', 'romba', 'kuzhi', 'illai', 'aam', 'thanni', 'kuppai', 'saalai', 'vilakku',
      'inga', 'periya'],
    te: ['undi', 'ledu', 'chala', 'gunta', 'avunu', 'ikkada', 'pedda', 'neellu', 'chetta', 'roddu', 'vaddu']
  };

  const STATE_CODES = new Set(('AN AP AR AS BR CH CG DD DL DN GA GJ HP HR JH JK KA KL LA LD MH ML MN MP MZ ' +
    'NL OD OR PB PY RJ SK TN TS TR UK UP WB').split(' '));

  // ---------- helpers ----------
  const hasLatin = (s) => /[a-z]/.test(s);

  function normalizeDigits(s) {
    // Devanagari, Kannada, Tamil and Telugu numerals -> ASCII
    const bases = [0x966, 0xce6, 0xbe6, 0xc66];
    return s.replace(/[०-९೦-೯௦-௯౦-౯]/g, (ch) => {
      const c = ch.codePointAt(0);
      for (const b of bases) if (c >= b && c <= b + 9) return String(c - b);
      return ch;
    });
  }

  // English words the hi-IN recogniser may write in Devanagari -> English.
  const LOAN = {};
  ('पॉटहोल:pothole पोटहोल:pothole पोथोल:pothole पॉथोल:pothole पॉट:pot पोट:pot होल:hole ' +
   'स्ट्रीट:street स्ट्रीटलाइट:streetlight लाइट:light लाइट्स:lights गार्बेज:garbage गारबेज:garbage ' +
   'ट्रैश:trash वाटर:water फ्लड:flood डीप:deep वेरी:very बिग:big स्मॉल:small लेफ्ट:left राइट:right ' +
   'लेन:lane रोड:road इज:is इज़:is वियर्ड:weird वीयर्ड:weird यस:yes येस:yes ओके:ok ओक:ok ' +
   'वायलेशन:violation वायोलेशन:violation वॉयलेशन:violation नंबर:number प्लेट:plate सेंड:send ' +
   'कैंसल:cancel नो:no नॉट:not').split(' ').forEach((p) => { const [k, v] = p.split(':'); LOAN[k.normalize('NFC')] = v; });

  function normalize(text) {
    const t = normalizeDigits(String(text || '').toLowerCase().normalize('NFC'))
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ').map((w) => LOAN[w] || w).join(' ');
    return ' ' + t + ' ';
  }

  const tokensOf = (norm) => norm.trim().split(' ').filter(Boolean);

  function levenshtein(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      prev = cur;
    }
    return prev[n];
  }

  // Does keyword `kw` appear in the normalized text?
  function matchWord(norm, tokens, kw) {
    if (!hasLatin(kw)) return norm.includes(kw);          // native script: substring (handles suffixes)
    if (kw.includes(' ')) return norm.includes(' ' + kw + ' ');
    if (tokens.includes(kw)) return true;
    if (kw.length >= 6) {                                  // fuzzy only for longer words, avoids false hits
      const maxDist = kw.length >= 9 ? 2 : 1;
      return tokens.some((t) => Math.abs(t.length - kw.length) <= maxDist && hasLatin(t) && levenshtein(t, kw) <= maxDist);
    }
    return false;
  }

  function bestKey(norm, tokens, table, order) {
    let best = null, bestScore = 0;
    for (const key of order || Object.keys(table)) {
      const score = table[key].reduce((n, kw) => n + (matchWord(norm, tokens, kw) ? 1 : 0), 0);
      if (score > bestScore) { best = key; bestScore = score; }
    }
    return best;
  }

  // ---------- public: language ----------
  function detectLang(text, fallback) {
    const counts = { hi: 0, kn: 0, ta: 0, te: 0 };
    let latin = 0;
    for (const ch of normalize(text)) {
      const c = ch.codePointAt(0);
      if (c >= 0x900 && c <= 0x97f) counts.hi++;
      else if (c >= 0xc80 && c <= 0xcff) counts.kn++;
      else if (c >= 0xb80 && c <= 0xbff) counts.ta++;
      else if (c >= 0xc00 && c <= 0xc7f) counts.te++;
      else if (/[a-zA-Z]/.test(ch)) latin++;
    }
    const scriptBest = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    const norm = normalize(text);
    const tokens = tokensOf(norm);
    const roman = {};
    for (const l of Object.keys(ROMAN_MARKERS)) roman[l] = tokens.filter((t) => ROMAN_MARKERS[l].includes(t)).length;
    const romanBest = Object.keys(roman).sort((a, b) => roman[b] - roman[a])[0];

    let lang = fallback || 'en';
    let mixed = false;
    if (counts[scriptBest] > 0) {
      lang = scriptBest;
      mixed = latin > 0;
    } else if (roman[romanBest] > 0) {
      lang = romanBest;
      mixed = tokens.length > roman[romanBest];   // Latin script, local words mixed with English
    } else if (latin > 0) {
      lang = 'en';
    }
    return { lang, mixed };
  }

  // ---------- public: yes / no ----------
  function classifyAnswer(text) {
    const norm = normalize(text);
    const tokens = tokensOf(norm);
    const hit = (list) => list.some((w) => (hasLatin(w) ? tokens.includes(w) : norm.includes(w)));
    if (hit(NO_WORDS)) return 'no';
    if (hit(YES_WORDS)) return 'yes';
    return 'unknown';
  }

  // ---------- public: number plate ----------
  const DIGIT_WORDS = {
    zero: 0, zeero: 0, shunya: 0, jero: 0, 'शून्य': 0, 'जीरो': 0,
    one: 1, won: 1, ek: 1, 'एक': 1,
    two: 2, to: 2, too: 2, do: 2, 'दो': 2,
    three: 3, tree: 3, teen: 3, 'तीन': 3,
    four: 4, for: 4, char: 4, chaar: 4, 'चार': 4,
    five: 5, paanch: 5, panch: 5, 'पांच': 5, 'पाँच': 5,
    six: 6, chhe: 6, chhah: 6, cheh: 6, 'छह': 6, 'छः': 6,
    seven: 7, saat: 7, 'सात': 7,
    eight: 8, ate: 8, aath: 8, 'आठ': 8,
    nine: 9, nau: 9, 'नौ': 9
  };
  const LETTER_WORDS = {
    ay: 'A', bee: 'B', be: 'B', see: 'C', sea: 'C', cee: 'C', dee: 'D', ee: 'E', ef: 'F', eff: 'F',
    gee: 'G', jee: 'G', aitch: 'H', eye: 'I', jay: 'J', kay: 'K', el: 'L', ell: 'L', em: 'M', en: 'N',
    oh: 'O', pee: 'P', cue: 'Q', queue: 'Q', ar: 'R', are: 'R', ess: 'S', es: 'S', tee: 'T', tea: 'T',
    you: 'U', yu: 'U', vee: 'V', doubleu: 'W', ex: 'X', why: 'Y', wy: 'Y', zed: 'Z', zee: 'Z',
    alpha: 'A', alfa: 'A', bravo: 'B', charlie: 'C', delta: 'D', echo: 'E', foxtrot: 'F', golf: 'G',
    hotel: 'H', india: 'I', juliet: 'J', kilo: 'K', lima: 'L', mike: 'M', november: 'N', oscar: 'O',
    papa: 'P', quebec: 'Q', romeo: 'R', sierra: 'S', tango: 'T', uniform: 'U', victor: 'V',
    whiskey: 'W', xray: 'X', yankee: 'Y', zulu: 'Z'
  };
  ('वन:1 टू:2 थ्री:3 फोर:4 फ़ोर:4 फाइव:5 फ़ाइव:5 सिक्स:6 सेवन:7 एट:8 नाइन:9 ज़ीरो:0 जीरो:0').split(' ')
    .forEach((p) => { const [k, v] = p.split(':'); DIGIT_WORDS[k.normalize('NFC')] = +v; });
  ('ए:A बी:B सी:C डी:D ई:E एफ:F जी:G एच:H आई:I जे:J के:K एल:L एम:M एन:N ओ:O पी:P क्यू:Q आर:R ' +
   'एस:S टी:T यू:U वी:V डब्ल्यू:W एक्स:X वाई:Y ज़ेड:Z जेड:Z केए:KA').split(' ')
    .forEach((p) => { const [k, v] = p.split(':'); LETTER_WORDS[k.normalize('NFC')] = v; });
  const REPEAT_WORDS = { double: 2, dabal: 2, dubal: 2, 'डबल': 2, triple: 3, 'ट्रिपल': 3 };
  const PLATE_STOP = new Set(['violation', 'challan', 'chalan', 'challen', 'plate', 'number', 'numberplate',
    'vehicle', 'is', 'the', 'of', 'no', 'hai', 'nambar', 'नंबर', 'प्लेट', 'पर', 'उल्लंघन', 'चालान', 'please']);

  function parsePlate(text) {
    let norm = normalize(text);
    // keep only what follows the trigger word, if any
    for (const trig of PLATE_TRIGGERS) {
      const i = norm.indexOf(trig);
      if (i >= 0) { norm = ' ' + norm.slice(i + trig.length).trim() + ' '; break; }
    }
    const chars = [];
    let repeat = 1;
    const push = (s) => { for (let r = 0; r < repeat; r++) chars.push(s); repeat = 1; };
    for (const tok of tokensOf(norm)) {
      if (PLATE_STOP.has(tok)) continue;
      if (REPEAT_WORDS[tok]) { repeat = REPEAT_WORDS[tok]; continue; }
      if (Object.prototype.hasOwnProperty.call(DIGIT_WORDS, tok)) { push(String(DIGIT_WORDS[tok])); continue; }
      if (Object.prototype.hasOwnProperty.call(LETTER_WORDS, tok)) { push(LETTER_WORDS[tok]); continue; }
      if (/^[a-z]$/.test(tok)) { push(tok.toUpperCase()); continue; }
      if (/^\d+$/.test(tok) && tok.length <= 4) { chars.push(...tok.split('')); repeat = 1; continue; }
      if (/^[a-z]{1,3}\d{1,4}$/.test(tok)) { chars.push(...tok.toUpperCase().split('')); repeat = 1; continue; }
      if (/^[a-z]{2,3}$/.test(tok)) { chars.push(...tok.toUpperCase().split('')); repeat = 1; continue; }
      if (/^[a-z0-9]{6,11}$/.test(tok) && /\d/.test(tok) && /[a-z]/.test(tok)) { chars.push(...tok.toUpperCase().split('')); repeat = 1; continue; }
      // anything else is treated as noise and ignored
    }
    const plate = chars.join('');
    const result = { plate, valid: false, reason: null };
    if (!/^[A-Z]{2}\d{2}[A-Z]{1,3}\d{4}$/.test(plate)) result.reason = plate ? 'format' : 'empty';
    else if (!STATE_CODES.has(plate.slice(0, 2))) result.reason = 'state';
    else result.valid = true;
    return result;
  }

  const spokenPlate = (plate) => plate.split('').join(' ');

  // ---------- public: landmark ----------
  function extractLandmark(text) {
    const t = String(text || '').trim();
    let m = t.match(/^(.+?)\s+(?:ke\s+pa+s+|ke\s+paas|के पास|ಹತ್ತಿರ|பக்கத்தில்|அருகில்|దగ్గర)(?=\s|$|[.,])/i);
    if (!m) m = t.match(/\b(?:near|opposite|opp|at|beside)\s+(.+?)(?:\s+(?:there|is|has|in|on)\b|[.,]|$)/i);
    if (!m) return '';
    let place = m[1].trim();
    // drop hazard / severity words that came along
    const all = [].concat(...Object.values(HAZARD_WORDS), ...Object.values(SEVERITY_WORDS)).filter((w) => !w.includes(' '));
    place = place.split(/\s+/).filter((w) => !all.includes(w.toLowerCase())).join(' ');
    if (place.length < 2 || place.length > 60) return '';
    return place.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  // ---------- public: full utterance ----------
  function parseUtterance(text, fallbackLang) {
    const norm = normalize(text);
    const tokens = tokensOf(norm);
    const { lang, mixed } = detectLang(text, fallbackLang);
    const isPlate = PLATE_TRIGGERS.some((t) => (hasLatin(t) ? norm.includes(' ' + t + ' ') || norm.includes(t) : norm.includes(t)));

    if (isPlate) {
      return { mode: 'plate', lang, mixed, ...parsePlate(text), transcript: text };
    }
    const hazard = bestKey(norm, tokens, HAZARD_WORDS);
    const severity = bestKey(norm, tokens, SEVERITY_WORDS, ['severe', 'big', 'small']) || 'medium';
    return {
      mode: hazard ? 'report' : 'unknown',
      hazard,
      severity,
      landmark: extractLandmark(text),
      lang,
      mixed,
      transcript: text
    };
  }

  return {
    BCP47, HAZARD_WORDS, SEVERITY_WORDS, STATE_CODES,
    normalize, levenshtein, detectLang, classifyAnswer, parsePlate, spokenPlate,
    extractLandmark, parseUtterance
  };
});
