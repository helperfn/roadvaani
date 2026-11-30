/*
 * RoadVaani app: the voice flow, storage, list and map.
 *
 * Flow: tap (or say "Road Vaani") -> listen -> understand -> get location ->
 *       read back + confirm -> save -> show on list and map.
 * Everything runs in the browser. No account, no API keys.
 */
(function () {
  'use strict';

  const P = window.RVParser;
  const T = window.RVText;
  const $ = (sel) => document.querySelector(sel);

  const KEY_REPORTS = 'roadvaani.reports.v1';
  const KEY_COUNTER = 'roadvaani.counter.v1';
  const KEY_PREFS = 'roadvaani.prefs.v1';

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const synth = window.speechSynthesis;

  const EMOJI = { pothole: '🕳️', streetlight: '💡', garbage: '🗑️', water: '🌊', brokenroad: '🚧', violation: '🚓' };
  const COLOR = { pothole: '#ff5c5c', streetlight: '#ffd23f', garbage: '#2ee59d', water: '#5aa9ff', brokenroad: '#ff9f43', violation: '#c58bff' };
  const SEV_WEIGHT = { severe: 3, big: 2, medium: 1, small: 0 };

  const DEMO_PHRASES = [
    'Pothole, left lane, very deep',
    'Silk Board ke paas bada gaddha hai',
    'Street light kharab hai',
    'Road is weird',
    'violation KA zero one A B one two three four',
    'सड़क पर गहरा गड्ढा है',
    'ಇಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಇದೆ',
    'இங்கே பெரிய குழி இருக்கு',
    'ఇక్కడ పెద్ద గుంత ఉంది'
  ];

  const state = {
    langMode: 'auto',   // 'auto' or a language code the user picked
    lang: 'en',         // language used for replies (last detected, or the user's pick)
    busy: false,
    cancel: false,
    handsFree: false,
    cameraOn: false,
    rec: null,          // active SpeechRecognition (for abort)
    wakeRec: null,
    cardResolve: null,  // set while the confirm card waits for Send / Cancel
    reports: []
  };

  // ---------- small utilities ----------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function loadJSON(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function saveJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; }
  }

  function el(tag, props, children) {
    const n = document.createElement(tag);
    Object.assign(n, props || {});
    (children || []).forEach((c) => n.append(c));
    return n;
  }

  function beep(freq, ms) {
    try {
      const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = freq || 880; g.gain.value = 0.08;
      o.connect(g); g.connect(ctx.destination); o.start();
      setTimeout(() => o.stop(), ms || 120);
    } catch (e) { /* audio is optional */ }
  }

  // ---------- on-screen status ----------
  function setStatus(text) { $('#status').textContent = text; }
  function setHeard(text) {
    const n = $('#heard');
    n.hidden = !text;
    n.textContent = text ? '🗣️ ' + text : '';
  }
  function setReply(text) {
    const n = $('#reply');
    n.hidden = !text;
    n.textContent = text ? '🤖 ' + text : '';
  }
  function setMic(mode) {
    const m = $('#mic');
    m.className = 'mic ' + mode;
    m.setAttribute('aria-pressed', mode === 'listening' ? 'true' : 'false');
    $('#micLabel').textContent = mode === 'listening' ? 'Listening…' : mode === 'busy' ? 'Working…' : 'Tap and speak';
  }

  // ---------- speaking (text to speech) ----------
  function pickVoice(lang) {
    if (!synth) return null;
    const want = (P.BCP47[lang] || 'en-IN').toLowerCase();
    const voices = synth.getVoices();
    return voices.find((v) => v.lang.toLowerCase() === want) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(lang)) || null;
  }

  // Shows the reply on screen and speaks it. Resolves when speech ends.
  function say(key, lang, vars) {
    const text = T.t(key, lang, vars);
    return sayText(text, lang);
  }
  function sayText(text, lang) {
    setReply(text);
    return new Promise((resolve) => {
      if (!synth || typeof SpeechSynthesisUtterance === 'undefined') { sleep(600).then(resolve); return; }
      try {
        synth.cancel();
        const u = new SpeechSynthesisUtterance(text);
        u.lang = P.BCP47[lang] || 'en-IN';
        const v = pickVoice(lang);
        if (v) u.voice = v;
        u.rate = 1.0;
        let done = false;
        const end = () => { if (!done) { done = true; clearTimeout(guard); resolve(); } };
        const guard = setTimeout(end, 9000);   // some browsers never fire onend
        u.onend = end; u.onerror = end;
        synth.speak(u);
      } catch (e) { resolve(); }
    });
  }

  // ---------- listening (speech to text) ----------
  function abortRec() {
    if (state.rec) { try { state.rec.abort(); } catch (e) { /* ignore */ } }
    if (state.textWaiter) state.textWaiter('');
  }

  // Typed mode (e.g. dictating into the text box with Wispr Flow): the text box replaces the mic
  // for every step of the conversation.
  function waitTyped(timeoutMs) {
    return new Promise((resolve) => {
      $('#demo').open = true;
      const box = $('#typeInput');
      box.focus();
      const timer = setTimeout(() => done(''), timeoutMs);
      function done(t) {
        clearTimeout(timer);
        if (state.textWaiter === done) state.textWaiter = null;
        resolve(t ? { text: t, confidence: 1 } : { text: '', confidence: 0, error: 'no-speech' });
      }
      state.textWaiter = done;
    });
  }
  const hear = (lang, ms) => (state.typed ? waitTyped(30000) : listen(lang, ms));

  // Auto-detect listens in English or Hindi only (the last detected one). Chrome hears one
  // language at a time, so reportFlow switches to the other one and asks again if it can't
  // understand the first try.
  const recLang = (lang) => (state.langMode === 'auto' ? (lang === 'hi' ? 'hi-IN' : 'en-IN') : (P.BCP47[lang] || 'en-IN'));

  // Resolves { text, confidence, error }. confidence 0 means "browser did not say".
  function listen(lang, timeoutMs) {
    return new Promise((resolve) => {
      if (!SR) { resolve({ text: '', confidence: 0, error: 'unsupported' }); return; }
      const rec = new SR();
      rec.lang = recLang(lang);
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      let finalText = '', lastInterim = '', conf = 0, done = false;
      const finish = (extra) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (state.rec === rec) state.rec = null;
        try { rec.abort(); } catch (e) { /* ignore */ }
        // Chrome sometimes stops without a final result; use what it showed live instead.
        if (!finalText.trim() && lastInterim.trim()) { finalText = lastInterim; conf = 0; extra = null; }
        const out = Object.assign({ text: finalText.trim(), confidence: conf }, extra || {});
        if (!out.text && !out.error) out.error = 'no-speech';
        resolve(out);
      };
      const timer = setTimeout(() => finish(), timeoutMs || 7000);
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const alt = e.results[i][0];
          if (e.results[i].isFinal) { finalText += alt.transcript + ' '; conf = alt.confidence || 0; }
          else interim += alt.transcript;
        }
        if (interim.trim()) lastInterim = interim;
        setHeard(finalText.trim() || interim);
        if (finalText.trim()) finish();
      };
      rec.onerror = (e) => finish({ error: e.error || 'error' });
      rec.onend = () => finish();
      state.rec = rec;
      try { rec.start(); } catch (e) { finish({ error: 'start-failed' }); }
    });
  }

  // Beep, show "Listening…", capture one utterance.
  async function captureSpeech(lang, timeoutMs) {
    if (state.typed) { setStatus('Type or dictate your answer, then press Enter.'); return waitTyped(30000); }
    setMic('listening');
    setStatus(T.t('listening', lang));
    beep(880, 110);
    const r = await listen(lang, timeoutMs);
    setMic('busy');
    return r;
  }

  // ---------- language ----------
  const replyLang = () => (state.langMode === 'auto' ? state.lang : state.langMode);
  function learnLang(parsed) {
    if (state.langMode === 'auto' && parsed && (parsed.lang === 'en' || parsed.lang === 'hi')) state.lang = parsed.lang;
  }

  // ---------- location and camera ----------
  // Started when the mic is tapped so it is ready by confirm time; reuses the last fix if a new one fails.
  function getLocation() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) { resolve(state.lastLoc || null); return; }
      navigator.geolocation.getCurrentPosition(
        (p) => { state.lastLoc = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) }; resolve(state.lastLoc); },
        () => resolve(state.lastLoc || null),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 }
      );
    });
  }

  async function snapshot() {
    if (!state.cameraOn || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return null;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: 640, height: 480 } });
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.srcObject = stream;
      await v.play();
      await sleep(500);
      const w = 320, h = Math.round(w * ((v.videoHeight / v.videoWidth) || 0.75));
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d').drawImage(v, 0, 0, w, h);
      stream.getTracks().forEach((t) => t.stop());
      return c.toDataURL('image/jpeg', 0.55);
    } catch (e) { return null; }
  }

  // ---------- confirm card ----------
  function showCard(html, isPlate) {
    const card = $('#card');
    const txt = $('#cardText');
    txt.textContent = '';
    if (isPlate) txt.append(el('div', { className: 'plate', textContent: html }));
    else txt.textContent = html;
    card.hidden = false;
  }
  function hideCard() { $('#card').hidden = true; $('#btnSend').textContent = 'Send'; }

  // Waits for: a spoken yes/no, the Send/Cancel buttons, or 4 seconds of silence (= yes).
  function waitForAnswer(lang, simulated) {
    return new Promise((resolve) => {
      let settled = false, left = 4, tick = null;
      const settle = (v) => {
        if (settled) return;
        settled = true;
        clearInterval(tick);
        state.cardResolve = null;
        abortRec();
        resolve(v);
      };
      state.cardResolve = settle;
      if (simulated || (!SR && !state.typed)) {   // demo phrase / no mic: 4s of silence counts as yes
        $('#btnSend').textContent = 'Send (' + left + ')';
        tick = setInterval(() => {
          left -= 1;
          $('#btnSend').textContent = 'Send (' + Math.max(left, 0) + ')';
          if (left <= 0) settle('yes');
        }, 1000);
        return;
      }
      // Real voice: no countdown (it fired while Chrome was still processing a spoken "no").
      // Wait for yes/no; total silence sends, unclear speech asks again rather than sending.
      $('#btnSend').textContent = 'Send';
      (async () => {
        let heardSomething = false;
        for (let i = 0; i < 2 && !settled; i++) {
          if (state.typed) setStatus('Type or dictate yes or no, then press Enter.');
          const h = await hear(lang, 6000);
          if (settled) return;
          if (h.text) {
            heardSomething = true;
            setHeard(h.text);
            const a = P.classifyAnswer(h.text);
            if (a !== 'unknown') { settle(a); return; }
          }
        }
        settle(heardSomething ? 'no' : 'yes');
      })();
    });
  }

  // ---------- reports ----------
  function nextId() {
    const n = (loadJSON(KEY_COUNTER, 4820) || 4820) + 1;
    saveJSON(KEY_COUNTER, n);
    return n;
  }

  function persist() { saveJSON(KEY_REPORTS, state.reports); }

  function addReport(data) {
    const r = Object.assign({ id: nextId(), ts: Date.now() }, data);
    state.reports.unshift(r);
    if (!saveJSON(KEY_REPORTS, state.reports) && r.photo) {   // storage full: drop photos and retry
      state.reports.forEach((x) => { delete x.photo; });
      persist();
    }
    renderAll();
    return r;
  }

  // Ask where we are; if GPS fails, ask the user to say a landmark.
  async function locate(rec, lang, simulated) {
    setStatus('Finding your location…');
    const loc = await (state.locPromise || getLocation());
    state.locPromise = null;
    if (loc) return loc;
    await say('noGps', lang);
    if (!simulated && !state.cancel) {
      const h = await captureSpeech(lang, 7000);
      if (h.text) rec.landmark = h.text;
    }
    return null;
  }

  // Confirm with the user and save. Returns 'sent' | 'retry' | 'cancel'.
  async function confirmAndSave(rec, lang, simulated) {
    const loc = await locate(rec, lang, simulated);
    if (state.cancel) return 'cancel';
    const photoPromise = snapshot();

    const what = T.describe(rec.hazard, rec.severity, lang);
    const spoken = rec.landmark ? T.t('confirmAt', lang, { what, place: rec.landmark }) : T.t('confirm', lang, { what });
    showCard(spoken);
    setStatus(spoken);
    setMic('busy');
    await sayText(spoken, lang);
    if (state.cancel) return 'cancel';
    const answer = await waitForAnswer(lang, simulated);
    hideCard();
    if (answer === 'no') return 'retry';
    if (answer === 'cancel' || state.cancel) return 'cancel';

    const saved = addReport({
      type: 'hazard', hazard: rec.hazard, severity: rec.severity, lang,
      transcript: rec.transcript || '', landmark: rec.landmark || '',
      lat: loc ? loc.lat : null, lng: loc ? loc.lng : null, acc: loc ? loc.acc : null,
      photo: await photoPromise
    });
    await finishSaved(saved, lang);
    return 'sent';
  }

  async function finishSaved(saved, lang) {
    const msg = T.t('sent', lang, { id: saved.id });
    setStatus('✅ ' + msg);
    showTab('report');
    await sayText(msg, lang);
  }

  // ---------- the number-plate (violation) flow ----------
  async function plateFlow(first, lang, simulated) {
    let cur = first, misses = 0;
    while (misses < 3 && !state.cancel) {
      if (cur && cur.valid) {
        const spoken = T.t('plateConfirm', lang, { plate: P.spokenPlate(cur.plate) });
        showCard(cur.plate, true);
        setStatus(spoken);
        await sayText(spoken, lang);
        if (state.cancel) return;
        const answer = await waitForAnswer(lang, simulated);
        hideCard();
        if (answer === 'cancel' || state.cancel) { await say('cancelled', lang); return; }
        if (answer === 'yes') {
          const rec = { transcript: first.transcript, landmark: '' };
          const loc = await locate(rec, lang, simulated);
          const photo = await snapshot();
          const saved = addReport({
            type: 'violation', plate: cur.plate, lang, transcript: first.transcript || '',
            landmark: rec.landmark, lat: loc ? loc.lat : null, lng: loc ? loc.lng : null,
            acc: loc ? loc.acc : null, photo
          });
          await finishSaved(saved, lang);
          return;
        }
        misses++;
        await say('retry', lang);
      } else {
        misses++;
        await say(cur && cur.plate ? 'plateBad' : 'plateAsk', lang);
      }
      if (simulated) { setStatus('Try a demo phrase again, or tap the mic.'); return; }
      const h = await captureSpeech(lang, 9000);
      if (state.cancel) return;
      if (!h.text) { setStatus(T.t('nothing', lang)); return; }
      setHeard(h.text);
      cur = P.parsePlate(h.text);
    }
    setStatus("Couldn't read the plate. Tap the mic to try again.");
  }

  // ---------- fallback: big tap buttons ----------
  function showIcons(lang) {
    const grid = $('#iconGrid');
    grid.textContent = '';
    ['pothole', 'streetlight', 'garbage', 'water', 'brokenroad'].forEach((h) => {
      const b = el('button', { className: 'icon-btn', type: 'button' }, [
        el('span', { className: 'em', textContent: EMOJI[h] }),
        el('span', { textContent: T.hazardLabel(h, lang) })
      ]);
      b.addEventListener('click', async () => {
        if (state.busy) return;
        $('#icons').hidden = true;
        state.busy = true; state.cancel = false;
        try { await confirmAndSave({ hazard: h, severity: 'medium', landmark: '', transcript: '(tapped)' }, lang, true); }
        finally { state.busy = false; setMic('idle'); }
      });
      grid.append(b);
    });
    $('#icons').hidden = false;
    setStatus('Tap what you see.');
  }

  // ---------- the main flow ----------
  async function reportFlow(pre) {
    let noise = 0, rejects = 0, flipped = false;
    // Auto mode: if the first try in one language gives nothing usable, ask again in the other.
    const flipLang = async () => {
      if (state.langMode !== 'auto' || flipped || state.typed) return false;
      flipped = true;
      state.lang = state.lang === 'hi' ? 'en' : 'hi';
      await say('retry', state.lang);
      return true;
    };
    while (!state.cancel) {
      const lang = replyLang();
      let heard, simulated = false;
      if (pre) { heard = { text: pre, confidence: 1 }; simulated = !state.typed; pre = null; setHeard(heard.text); }
      else heard = await captureSpeech(lang, 7000);
      if (state.cancel) return;

      if (heard.error === 'not-allowed' || heard.error === 'service-not-allowed') {
        setStatus(T.t('micDenied', lang)); setReply(''); $('#demo').open = true; return;
      }
      if (heard.error === 'unsupported') {
        setStatus('This browser has no speech recognition. Use Chrome or Edge, or tap a demo phrase.');
        $('#demo').open = true; return;
      }
      if (heard.error === 'network') {
        setStatus('Speech service needs internet. Try the demo phrases or the tap buttons.');
        showIcons(lang); return;
      }
      if (!heard.text) {                       // silence: say so and stop listening
        if (!simulated && await flipLang()) continue;
        await say('nothing', lang); setStatus(T.t('nothing', lang)); return;
      }
      if (heard.confidence > 0 && heard.confidence < 0.6) {   // too noisy to trust
        noise++;
        await say('noisy', lang);
        if (noise >= 2) { showIcons(lang); return; }
        continue;
      }

      setHeard(heard.text);
      let parsed = P.parseUtterance(heard.text, state.lang);
      learnLang(parsed);
      const l2 = replyLang();

      if (parsed.mode === 'plate') { await plateFlow(parsed, l2, simulated); return; }

      if (parsed.mode === 'unknown' && !simulated && await flipLang()) continue;
      if (parsed.mode === 'unknown') {         // ask once, accept a one-word answer
        await say('askHazard', l2);
        if (simulated) { showIcons(l2); return; }
        const h2 = await captureSpeech(l2, 7000);
        if (state.cancel) return;
        const p2 = h2.text ? P.parseUtterance(h2.text, l2) : null;
        if (p2 && p2.hazard) { setHeard(h2.text); parsed = Object.assign(parsed, p2, { transcript: heard.text + ' / ' + h2.text }); }
        else { showIcons(l2); return; }
      }

      const result = await confirmAndSave(parsed, l2, simulated);
      if (result !== 'retry') return;
      rejects++;
      if (rejects >= 3) { showIcons(l2); return; }
      await say('retry', l2);
      if (simulated) return;
    }
  }

  async function runReport(pre, typed) {
    if (state.busy) return;
    state.busy = true; state.cancel = false; state.typed = !!typed;
    $('#icons').hidden = true; hideCard(); setReply(''); setHeard('');
    if (state.langMode === 'auto') state.lang = 'en';   // each tap starts in English, flips to Hindi once if unclear
    try { await reportFlow(pre); }
    catch (e) { console.error(e); setStatus('Something went wrong. Tap the mic to try again.'); }
    finally {
      state.busy = false; state.cancel = false; state.typed = false; setMic('idle');
      if (state.handsFree) startWake();
    }
  }

  function cancelAll() {
    state.cancel = true;
    abortRec();
    if (synth) try { synth.cancel(); } catch (e) { /* ignore */ }
    if (state.cardResolve) state.cardResolve('cancel');
    hideCard();
    setStatus('Cancelled.'); setReply('');
  }

  // ---------- hands-free wake phrase ----------
  const WAKE = /road\s*v[aā]+n[iī]+|रोड\s*वा[णन][ीि]|ರೋಡ್\s*ವಾಣಿ/i;

  function stopWake() {
    if (state.wakeRec) { const r = state.wakeRec; state.wakeRec = null; r.onend = null; try { r.abort(); } catch (e) { /* ignore */ } }
  }
  function startWake() {
    if (!SR || !state.handsFree || state.busy || state.wakeRec) return;
    const rec = new SR();
    rec.continuous = true; rec.interimResults = true;
    rec.lang = recLang(replyLang());
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const txt = e.results[i][0].transcript;
        const m = txt.match(WAKE);
        if (!m) continue;
        const rest = txt.slice(m.index + m[0].length).trim();
        stopWake();
        // "Road Vaani, pothole very deep": use the rest directly if we got a final result
        if (e.results[i].isFinal && rest.length > 2) runReport(rest);
        else runReport();
        return;
      }
    };
    rec.onerror = () => { /* onend restarts */ };
    rec.onend = () => { state.wakeRec = null; if (state.handsFree && !state.busy) setTimeout(startWake, 400); };
    try { rec.start(); state.wakeRec = rec; setStatus('Hands-free is on. Say “Road Vaani”.'); } catch (e) { /* ignore */ }
  }

  // ---------- list, clusters and map ----------
  function distanceM(a, b) {
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }

  // Reports of the same hazard within 40 m count as one spot with several reporters.
  function buildSpots(reports) {
    const spots = [];
    reports.filter((r) => r.type === 'hazard').forEach((r) => {
      const near = r.lat != null && spots.find((s) => s.hazard === r.hazard && s.lat != null && distanceM(s, r) <= 40);
      if (near) { near.items.push(r); near.sev = Math.max(near.sev, SEV_WEIGHT[r.severity] || 0); near.ts = Math.max(near.ts, r.ts); }
      else spots.push({ hazard: r.hazard, lat: r.lat, lng: r.lng, items: [r], sev: SEV_WEIGHT[r.severity] || 0, ts: r.ts });
    });
    reports.filter((r) => r.type === 'violation').forEach((r) => spots.push({ hazard: 'violation', lat: r.lat, lng: r.lng, items: [r], sev: 0, ts: r.ts }));
    spots.sort((a, b) => (b.items.length - a.items.length) || (b.sev - a.sev) || (b.ts - a.ts));
    return spots;
  }

  const timeAgo = (ts) => {
    const m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' d ago';
  };

  function spotTitle(s) {
    const first = s.items[0];
    if (s.hazard === 'violation') return 'Violation: ' + first.plate;
    const sev = T.severityLabel(first.severity, 'en');
    return T.hazardLabel(s.hazard, 'en') + (sev ? ' (' + sev + ')' : '');
  }

  function renderList() {
    const spots = buildSpots(state.reports);
    const list = $('#list');
    list.textContent = '';
    $('#count').textContent = String(state.reports.length);
    $('#empty').hidden = state.reports.length > 0;
    spots.forEach((s) => {
      const first = s.items[0];
      const n = s.items.length;
      const where = first.landmark || (first.lat != null ? first.lat.toFixed(4) + ', ' + first.lng.toFixed(4) : 'no location');
      const li = el('li', { className: 'item' }, [
        el('span', { className: 'em', textContent: EMOJI[s.hazard] || '📍' }),
        el('span', { className: 'title', textContent: spotTitle(s) }),
        el('span', { className: 'badge' + (n >= 3 ? ' hot' : ''), textContent: n > 1 ? n + ' reports' : 'ID ' + first.id }),
        el('span', { className: 'meta', textContent: where + ' · ' + timeAgo(s.ts) + (s.hazard === 'violation' ? ' · unverified' : '') })
      ]);
      if (first.photo) li.append(el('img', { src: first.photo, alt: 'Attached photo' }));
      list.append(li);
    });
  }

  let map = null, layer = null;
  function initMap() {
    if (map || typeof L === 'undefined') return;
    map = L.map('map', { zoomControl: true }).setView([12.9716, 77.5946], 12);
    const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap contributors'
    }).addTo(map);
    tiles.on('tileerror', () => { $('#mapNote').hidden = false; });
    layer = L.layerGroup().addTo(map);
  }

  function renderMap() {
    if (!map) return;
    layer.clearLayers();
    const pts = [];
    buildSpots(state.reports).forEach((s) => {
      if (s.lat == null) return;
      const n = s.items.length;
      const m = L.circleMarker([s.lat, s.lng], {
        radius: 9 + Math.min(n, 8) * 2, color: '#0b0f14', weight: 2,
        fillColor: COLOR[s.hazard] || '#fff', fillOpacity: 0.9
      });
      m.bindPopup(
        '<b>' + spotTitle(s).replace(/[<>&]/g, '') + '</b><br>' + n + ' report' + (n > 1 ? 's' : '') +
        '<br>ID ' + s.items.map((i) => i.id).join(', ')
      );
      m.addTo(layer);
      pts.push([s.lat, s.lng]);
    });
    if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 16 });
  }

  function renderAll() { renderList(); renderMap(); }

  // ---------- sample data and export ----------
  function loadSample() {
    const base = { lat: 12.9177, lng: 77.6238 };            // near Silk Board, Bengaluru
    const now = Date.now(), h = 3600000;
    const mk = (hazard, severity, dLat, dLng, hoursAgo, landmark, extra) => Object.assign({
      id: nextId(), type: 'hazard', hazard, severity, lang: 'en', transcript: '(sample)',
      landmark: landmark || '', lat: base.lat + dLat, lng: base.lng + dLng, acc: 15, ts: now - hoursAgo * h
    }, extra || {});
    const sample = [
      mk('pothole', 'severe', 0, 0, 2, 'Silk Board'),
      mk('pothole', 'big', 0.00008, 0.00005, 5, 'Silk Board'),
      mk('pothole', 'severe', -0.00006, 0.00009, 8, 'Silk Board'),
      mk('pothole', 'big', 0.0001, -0.00004, 20, 'Silk Board'),
      mk('pothole', 'medium', 0.021, 0.012, 30, 'Koramangala'),
      mk('pothole', 'small', 0.034, -0.02, 50, 'Jayanagar'),
      mk('streetlight', 'medium', 0.012, 0.004, 12, 'BTM Layout'),
      mk('garbage', 'big', -0.011, 0.018, 26, 'HSR Layout'),
      mk('water', 'severe', 0.03, 0.03, 4, 'Marathahalli'),
      mk('brokenroad', 'big', -0.02, -0.01, 40, 'Electronic City'),
      Object.assign(mk('pothole', 'medium', 0, 0, 1), { type: 'violation', hazard: undefined, severity: undefined, plate: 'KA01AB1234', lat: base.lat + 0.004, lng: base.lng + 0.002 })
    ];
    state.reports = sample.concat(state.reports);
    persist();
    renderAll();
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(state.reports.map((r) => Object.assign({}, r, { photo: r.photo ? '(photo omitted)' : undefined })), null, 2)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'roadvaani-reports.json' });
    document.body.append(a); a.click(); a.remove();
  }

  // ---------- tabs and wiring ----------
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
    document.querySelectorAll('.tabbtn').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'map') { initMap(); renderMap(); setTimeout(() => map && map.invalidateSize(), 60); }
  }

  function savePrefs() { saveJSON(KEY_PREFS, { langMode: state.langMode, cameraOn: state.cameraOn }); }

  function init() {
    state.reports = loadJSON(KEY_REPORTS, []);
    const prefs = loadJSON(KEY_PREFS, {});
    state.langMode = prefs.langMode || 'auto';
    if (state.langMode !== 'auto') state.lang = state.langMode;
    state.cameraOn = !!prefs.cameraOn;
    $('#lang').value = state.langMode;
    // Warm up GPS on load only if already allowed (a prompt during mic start can break listening).
    try {
      navigator.permissions.query({ name: 'geolocation' })
        .then((p) => { if (p.state === 'granted') state.locPromise = getLocation(); }).catch(() => {});
    } catch (e) { /* ignore */ }
    $('#cameraOn').checked = state.cameraOn;

    $('#mic').addEventListener('click', () => { if (state.busy) cancelAll(); else runReport(); });
    $('#btnSend').addEventListener('click', () => state.cardResolve && state.cardResolve('yes'));
    $('#btnCancel').addEventListener('click', () => state.cardResolve && state.cardResolve('no'));

    $('#lang').addEventListener('change', (e) => {
      state.langMode = e.target.value;
      if (state.langMode !== 'auto') state.lang = state.langMode;
      savePrefs();
    });
    $('#cameraOn').addEventListener('change', async (e) => {
      state.cameraOn = e.target.checked;
      if (state.cameraOn) {                    // ask for permission once, up front
        const test = await snapshot();
        if (!test) { state.cameraOn = false; e.target.checked = false; setStatus('Camera is not available or was blocked.'); }
      }
      savePrefs();
    });
    $('#handsFree').addEventListener('change', (e) => {
      state.handsFree = e.target.checked;
      if (state.handsFree) {
        if (!SR) { e.target.checked = false; state.handsFree = false; setStatus('Hands-free needs Chrome or Edge.'); return; }
        startWake();
      } else { stopWake(); setStatus('Hands-free is off.'); }
    });

    const phrases = $('#demoPhrases');
    DEMO_PHRASES.forEach((p) => {
      const b = el('button', { className: 'phrase', type: 'button', textContent: p });
      b.addEventListener('click', () => runReport(p));
      phrases.append(b);
    });
    $('#typeForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#typeInput').value.trim();
      if (!v) return;
      $('#typeInput').value = '';
      if (state.textWaiter) state.textWaiter(v);     // answering a question the app asked
      else if (!state.busy) runReport(v, true);
    });

    document.querySelectorAll('.tabbtn').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));
    $('#btnSample').addEventListener('click', loadSample);
    $('#btnExport').addEventListener('click', exportJSON);
    $('#btnClear').addEventListener('click', () => {
      if (!state.reports.length || window.confirm('Delete all saved reports on this device?')) { state.reports = []; persist(); renderAll(); }
    });

    if (synth && synth.onvoiceschanged !== undefined) synth.onvoiceschanged = () => {};   // warm up voice list
    renderAll();

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* offline shell is optional */ });
    }
    if (!SR) setStatus('Voice needs Chrome or Edge. You can still tap a demo phrase below.');
  }

  window.RoadVaani = { state, runReport, buildSpots };   // handy for tests and debugging
  init();
})();
