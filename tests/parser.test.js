// Run: node tests/parser.test.js   (no dependencies)
const assert = require('assert');
const P = require('../web/parser.js');
const T = require('../web/i18n.js');

let pass = 0;
function check(name, fn) { try { fn(); pass++; console.log('ok  -', name); } catch (e) { console.error('FAIL -', name, '\n    ', e.message); process.exitCode = 1; } }

check('English pothole + severity', () => {
  const r = P.parseUtterance('Pothole, left lane, very deep');
  assert.strictEqual(r.mode, 'report'); assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.severity, 'severe'); assert.strictEqual(r.lang, 'en');
});
check('Hinglish with landmark', () => {
  const r = P.parseUtterance('Silk Board ke paas bada gaddha hai');
  assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.severity, 'big'); assert.strictEqual(r.lang, 'hi'); assert.strictEqual(r.landmark, 'Silk Board'); assert.ok(r.mixed);
});
check('Hindi script', () => {
  const r = P.parseUtterance('सड़क पर गहरा गड्ढा है');
  assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.severity, 'severe'); assert.strictEqual(r.lang, 'hi');
});
check('Kannada script', () => {
  const r = P.parseUtterance('ಇಲ್ಲಿ ದೊಡ್ಡ ಗುಂಡಿ ಇದೆ');
  assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.severity, 'big'); assert.strictEqual(r.lang, 'kn');
});
check('Tamil script', () => {
  const r = P.parseUtterance('இங்கே பெரிய குழி இருக்கு');
  assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.lang, 'ta');
});
check('Telugu script', () => {
  const r = P.parseUtterance('ఇక్కడ పెద్ద గుంత ఉంది');
  assert.strictEqual(r.hazard, 'pothole'); assert.strictEqual(r.lang, 'te');
});
check('Streetlight romanized', () => assert.strictEqual(P.parseUtterance('Street light kharab hai').hazard, 'streetlight'));
check('Garbage / water', () => {
  assert.strictEqual(P.parseUtterance('kachra pada hai yahan').hazard, 'garbage');
  assert.strictEqual(P.parseUtterance('road pe paani bhara hai').hazard, 'water');
});
check('Misspelling is tolerated (fuzzy)', () => assert.strictEqual(P.parseUtterance('big potthole near the bridge').hazard, 'pothole'));
check('Unknown hazard asks again', () => assert.strictEqual(P.parseUtterance('Road is weird').mode, 'unknown'));
check('Plate: spoken digits and letters', () => {
  const r = P.parseUtterance('violation KA zero one A B one two three four');
  assert.strictEqual(r.mode, 'plate'); assert.strictEqual(r.plate, 'KA01AB1234'); assert.ok(r.valid);
});
check('Plate: double + NATO + hindi digits', () => {
  const r = P.parsePlate('violation MH zero four double alpha ek do teen char');
  assert.strictEqual(r.plate, 'MH04AA1234'); assert.ok(r.valid);
});
check('Plate: compact token', () => assert.strictEqual(P.parsePlate('violation ka01ab1234').plate, 'KA01AB1234'));
check('Plate: invalid format is rejected', () => {
  const r = P.parsePlate('violation K A one two'); assert.strictEqual(r.valid, false);
});
check('Plate: unknown state code is rejected', () => {
  const r = P.parsePlate('violation Z Z zero one A B one two three four'); assert.strictEqual(r.valid, false); assert.strictEqual(r.reason, 'state');
});
check('Yes / no across languages', () => {
  for (const y of ['yes', 'haan', 'हाँ', 'ಹೌದು', 'ஆம்', 'అవును', 'avunu']) assert.strictEqual(P.classifyAnswer(y), 'yes', y);
  for (const n of ['no', 'nahi', 'नहीं', 'ಇಲ್ಲ', 'இல்லை', 'లేదు', 'illa']) assert.strictEqual(P.classifyAnswer(n), 'no', n);
  assert.strictEqual(P.classifyAnswer('mumble'), 'unknown');
});
check('Replies are short and localized', () => {
  for (const l of ['en', 'hi', 'kn', 'ta', 'te']) {
    const s = T.t('confirm', l, { what: T.describe('pothole', 'severe', l) });
    assert.ok(s.split(/\s+/).length <= 14, l + ': ' + s); assert.ok(!s.includes('{'));
  }
});
console.log(`\n${pass} checks passed`);
