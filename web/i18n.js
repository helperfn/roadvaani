/*
 * RoadVaani spoken + on-screen replies in five languages.
 * Every reply is deliberately short (under 12 words) so it works while riding.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RVText = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LANG_NAMES = { en: 'English', hi: 'हिन्दी', kn: 'ಕನ್ನಡ', ta: 'தமிழ்', te: 'తెలుగు' };

  const HAZARD = {
    pothole:     { en: 'Pothole', hi: 'गड्ढा', kn: 'ಗುಂಡಿ', ta: 'குழி', te: 'గుంత' },
    streetlight: { en: 'Streetlight', hi: 'स्ट्रीट लाइट', kn: 'ಬೀದಿ ದೀಪ', ta: 'தெருவிளக்கு', te: 'వీధి దీపం' },
    garbage:     { en: 'Garbage', hi: 'कचरा', kn: 'ಕಸ', ta: 'குப்பை', te: 'చెత్త' },
    water:       { en: 'Waterlogging', hi: 'जलभराव', kn: 'ನೀರು ನಿಲ್ಲುವಿಕೆ', ta: 'தண்ணீர் தேக்கம்', te: 'నీరు నిలవడం' },
    brokenroad:  { en: 'Broken road', hi: 'टूटी सड़क', kn: 'ಒಡೆದ ರಸ್ತೆ', ta: 'உடைந்த சாலை', te: 'పగిలిన రోడ్డు' }
  };

  const SEVERITY = {
    small:  { en: 'small', hi: 'छोटा', kn: 'ಚಿಕ್ಕದು', ta: 'சிறியது', te: 'చిన్నది' },
    medium: { en: '', hi: '', kn: '', ta: '', te: '' },
    big:    { en: 'big', hi: 'बड़ा', kn: 'ದೊಡ್ಡದು', ta: 'பெரியது', te: 'పెద్దది' },
    severe: { en: 'severe', hi: 'गंभीर', kn: 'ಗಂಭೀರ', ta: 'தீவிரம்', te: 'తీవ్రమైన' }
  };

  const MSG = {
    listening:  { en: 'Listening…', hi: 'सुन रहा हूँ…', kn: 'ಕೇಳುತ್ತಿದ್ದೇನೆ…', ta: 'கேட்கிறேன்…', te: 'వింటున్నాను…' },
    noisy:      { en: 'Too noisy, please say it again.', hi: 'आवाज़ साफ़ नहीं है, कृपया दोबारा बोलिए।', kn: 'ಶಬ್ದ ಹೆಚ್ಚು, ದಯವಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.', ta: 'சத்தம் அதிகம், மீண்டும் சொல்லுங்கள்.', te: 'శబ్దం ఎక్కువగా ఉంది, మళ్లీ చెప్పండి.' },
    nothing:    { en: "I didn't hear anything.", hi: 'कुछ सुनाई नहीं दिया।', kn: 'ಏನೂ ಕೇಳಿಸಲಿಲ್ಲ.', ta: 'எதுவும் கேட்கவில்லை.', te: 'ఏమీ వినిపించలేదు.' },
    confirm:    { en: '{what}, near your location. Say yes to send.', hi: '{what}, आपकी लोकेशन के पास। भेजने के लिए हाँ बोलिए।', kn: '{what}, ನಿಮ್ಮ ಸ್ಥಳದ ಹತ್ತಿರ. ಕಳುಹಿಸಲು ಹೌದು ಎನ್ನಿ.', ta: '{what}, உங்கள் இடத்திற்கு அருகில். அனுப்ப ஆம் என்று சொல்லுங்கள்.', te: '{what}, మీ ప్రదేశం దగ్గర. పంపడానికి అవును అనండి.' },
    confirmAt:  { en: '{what}, at {place}. Say yes to send.', hi: '{what}, {place} पर। भेजने के लिए हाँ बोलिए।', kn: '{what}, {place} ಬಳಿ. ಕಳುಹಿಸಲು ಹೌದು ಎನ್ನಿ.', ta: '{what}, {place} அருகில். அனுப்ப ஆம் என்று சொல்லுங்கள்.', te: '{what}, {place} దగ్గర. పంపడానికి అవును అనండి.' },
    sent:       { en: 'Reported. ID {id}. Thank you.', hi: 'रिपोर्ट हो गई। आईडी {id}। धन्यवाद।', kn: 'ವರದಿ ಮಾಡಲಾಗಿದೆ. ಐಡಿ {id}. ಧನ್ಯವಾದ.', ta: 'பதிவு செய்யப்பட்டது. ஐடி {id}. நன்றி.', te: 'నివేదించబడింది. ఐడి {id}. ధన్యవాదాలు.' },
    retry:      { en: 'Okay, tell me again.', hi: 'ठीक है, फिर से बताइए।', kn: 'ಸರಿ, ಮತ್ತೆ ಹೇಳಿ.', ta: 'சரி, மீண்டும் சொல்லுங்கள்.', te: 'సరే, మళ్లీ చెప్పండి.' },
    askHazard:  { en: 'Is this a pothole, streetlight, garbage, or water?', hi: 'यह गड्ढा, स्ट्रीट लाइट, कचरा या पानी है?', kn: 'ಇದು ಗುಂಡಿ, ಬೀದಿ ದೀಪ, ಕಸ ಅಥವಾ ನೀರೇ?', ta: 'இது குழி, தெருவிளக்கு, குப்பை அல்லது தண்ணீரா?', te: 'ఇది గుంత, వీధి దీపం, చెత్త లేదా నీరా?' },
    cancelled:  { en: 'Cancelled.', hi: 'रद्द किया।', kn: 'ರದ್ದು ಮಾಡಲಾಗಿದೆ.', ta: 'ரத்து செய்யப்பட்டது.', te: 'రద్దు చేయబడింది.' },
    noGps:      { en: "Can't find location. Please say the landmark.", hi: 'लोकेशन नहीं मिली। कृपया लैंडमार्क बोलिए।', kn: 'ಸ್ಥಳ ಸಿಗಲಿಲ್ಲ. ಹತ್ತಿರದ ಗುರುತು ಹೇಳಿ.', ta: 'இடம் கிடைக்கவில்லை. அருகிலுள்ள அடையாளத்தைச் சொல்லுங்கள்.', te: 'స్థానం దొరకలేదు. సమీప గుర్తు చెప్పండి.' },
    plateAsk:   { en: 'Say the vehicle number.', hi: 'गाड़ी का नंबर बोलिए।', kn: 'ವಾಹನ ಸಂಖ್ಯೆ ಹೇಳಿ.', ta: 'வாகன எண்ணைச் சொல்லுங்கள்.', te: 'వాహన నంబర్ చెప్పండి.' },
    plateBad:   { en: "That doesn't look like a valid number plate. Please repeat.", hi: 'यह सही नंबर प्लेट नहीं लगती। फिर से बोलिए।', kn: 'ಇದು ಸರಿಯಾದ ನಂಬರ್ ಪ್ಲೇಟ್ ಅಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.', ta: 'இது சரியான எண் தகடு போல இல்லை. மீண்டும் சொல்லுங்கள்.', te: 'ఇది సరైన నంబర్ ప్లేట్ లా లేదు. మళ్లీ చెప్పండి.' },
    plateConfirm: { en: 'Plate {plate}. Say yes to send.', hi: 'नंबर प्लेट {plate}। भेजने के लिए हाँ बोलिए।', kn: 'ನಂಬರ್ ಪ್ಲೇಟ್ {plate}. ಕಳುಹಿಸಲು ಹೌದು ಎನ್ನಿ.', ta: 'எண் தகடு {plate}. அனுப்ப ஆம் என்று சொல்லுங்கள்.', te: 'నంబర్ ప్లేట్ {plate}. పంపడానికి అవును అనండి.' },
    micDenied:  { en: 'Microphone is blocked. Allow it in the browser, or use the demo phrases.', hi: 'माइक बंद है। ब्राउज़र में अनुमति दें, या डेमो वाक्य चुनें।', kn: 'ಮೈಕ್ ನಿರ್ಬಂಧಿತ. ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ, ಅಥವಾ ಡೆಮೊ ವಾಕ್ಯ ಬಳಸಿ.', ta: 'மைக் தடுக்கப்பட்டுள்ளது. உலாவியில் அனுமதியுங்கள், அல்லது டெமோ வாக்கியங்களைப் பயன்படுத்துங்கள்.', te: 'మైక్ నిరోధించబడింది. బ్రౌజర్‌లో అనుమతించండి, లేదా డెమో వాక్యాలు వాడండి.' }
  };

  function fill(template, vars) {
    return template.replace(/\{(\w+)\}/g, (_, k) => (vars && vars[k] != null ? vars[k] : ''));
  }

  function t(key, lang, vars) {
    const entry = MSG[key];
    if (!entry) return '';
    return fill(entry[lang] || entry.en, vars).replace(/\s+/g, ' ').trim();
  }

  function hazardLabel(key, lang) {
    return (HAZARD[key] && (HAZARD[key][lang] || HAZARD[key].en)) || key || '';
  }

  function severityLabel(key, lang) {
    return (SEVERITY[key] && (SEVERITY[key][lang] != null ? SEVERITY[key][lang] : SEVERITY[key].en)) || '';
  }

  // "Pothole, severe" (severity omitted when not stated)
  function describe(hazard, severity, lang) {
    const parts = [hazardLabel(hazard, lang), severityLabel(severity, lang)].filter(Boolean);
    return parts.join(', ');
  }

  return { LANG_NAMES, HAZARD, SEVERITY, MSG, t, hazardLabel, severityLabel, describe };
});
