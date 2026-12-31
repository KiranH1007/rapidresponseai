/**
 * UI Translations (English & Hindi)
 *
 * Lightweight zero-dependency i18n dictionary powering the instant `EN | हिन्दी`
 * language toggle without separate websites or page reloads. Hinglish remains
 * supported strictly inside the backend voice/fallback safety engine.
 */

export type UiLanguage = 'en' | 'hi';

export interface Translations {
  header: {
    subtitle: string;
    fieldIntake: string;
    controlRoom: string;
    enterprise: string;
    enterpriseTitle: string;
    helpAriaLabel: string;
    helpTitle: string;
    languageToggleAria: string;
  };
  app: {
    enterpriseBar: string;
    backToKiosk: string;
    close: string;
    analyzingTitle: string;
    analyzingSubtitle: string;
    analysisFailed: string;
    tryAgain: string;
  };
  form: {
    title: string;
    subtitle: string;
    emergencyNow: string;
    reportHazard: string;
    voiceLiveReady: string;
    voiceClipReady: string;
    tapToSpeak: string;
    recordClip15s: string;
    listeningStop: string;
    stopRecording: (secs: number, max: number) => string;
    record15sAudio: string;
    stopAudio: string;
    audioAttached: (label: string) => string;
    audioUnavailable: string;
    micDenied: string;
    dictationStopped: string;
    remove: string;
    whatHappened: string;
    describeLabel: string;
    describeOptional: string;
    describePlaceholder: string;
    minCharsError: (remaining: number) => string;
    attachPhoto: string;
    photoHint: string;
    photoTypeError: string;
    photoSizeError: string;
    liveGps: string;
    locating: string;
    usePlantB: string;
    manual: string;
    locationAcquired: (lat: string, lng: string) => string;
    locationErrorPrefix: string;
    geoNotSupported: string;
    manualHint: string;
    latitude: string;
    longitude: string;
    setLocationManually: string;
    invalidCoords: string;
    getHelpNow: string;
    sendHazardReport: string;
    locationRequiredHint: string;
    hazards: {
      chemical: { label: string; hint: string; template: string };
      electrical: { label: string; hint: string; template: string };
      machinery: { label: string; hint: string; template: string };
      fire: { label: string; hint: string; template: string };
      medical: { label: string; hint: string; template: string };
    };
  };
  safety: {
    heading: string;
    offlineNote: string;
  };
  help: {
    title: string;
    subtitle: string;
    safetyLabel: string;
    safetyBodyBefore: string;
    safetyBodyAfter: string;
    quickStart: string;
    steps: Array<{ title: string; body: string }>;
    exampleHeading: string;
    exampleScenario: string;
    exampleBody: string;
    exampleOutputLabel: string;
    exampleBullets: string[];
    whatYouGet: string;
    features: Array<{ title: string; body: string }>;
    proTips: string;
    tips: string[];
  };
  analysis: {
    severitySuffix: string;
    copy: string;
    copied: string;
    shareLocation: string;
    exportReport: string;
    whatNotToDo: string;
    immediateSteps: string;
    nearbyResources: string;
    reportAnother: string;
  };
}

export const TRANSLATIONS: Record<UiLanguage, Translations> = {
  en: {
    header: {
      subtitle: 'Apex Plant B · Bengaluru · Zero-Login Field Kiosk',
      fieldIntake: 'Field Intake',
      controlRoom: 'EHS Control Room',
      enterprise: 'Enterprise',
      enterpriseTitle: 'Open Enterprise Admin, BYOD Intake & Auth Shell',
      helpAriaLabel: 'How to use Rapid Response AI',
      helpTitle: 'System Guide & Safety Boundaries',
      languageToggleAria: 'Select website language',
    },
    app: {
      enterpriseBar: 'Enterprise Multi-Tenant Mode',
      backToKiosk: 'Back to Field Kiosk',
      close: 'Close',
      analyzingTitle: 'Analyzing Scene & Matching Plant SOP...',
      analyzingSubtitle: 'Running safety classification and deterministic escalation checks.',
      analysisFailed: 'Analysis Failed',
      tryAgain: 'Try Again',
    },
    form: {
      title: 'Report an Incident',
      subtitle: 'Speak in English or Hindi — or tap what happened below.',
      emergencyNow: 'Emergency Now',
      reportHazard: 'Report a Hazard',
      voiceLiveReady: 'Live Voice Dictation · Ready',
      voiceClipReady: '15s Voice Clip · Auto-Translated',
      tapToSpeak: 'Tap to Speak Incident',
      recordClip15s: 'Record Voice Clip (15s)',
      listeningStop: 'Listening — Tap to Stop',
      stopRecording: (secs, max) => `Stop Recording (${secs}s / ${max}s)`,
      record15sAudio: 'Record 15s Audio',
      stopAudio: 'Stop Audio',
      audioAttached: (label) => `Voice audio attached (${label}) — ready to analyze`,
      audioUnavailable: 'Audio recording is unavailable in this browser. Please type or use a hazard card.',
      micDenied: 'Microphone permission denied. Use a hazard card or type the incident.',
      dictationStopped: 'Live dictation stopped. You can record a 15s audio clip or type below.',
      remove: 'Remove',
      whatHappened: 'What happened? (Tap 1)',
      describeLabel: 'Describe What Happened',
      describeOptional: '(optional — voice recorded)',
      describePlaceholder: 'Describe location, hazard, injuries, or number of workers affected...',
      minCharsError: (remaining) => `Please enter at least 10 characters (${remaining} more needed).`,
      attachPhoto: 'Attach scene photo (optional)',
      photoHint: 'Drag & drop JPEG, PNG, WebP (max 50MB)',
      photoTypeError: 'Please upload a JPEG, PNG, or WebP image.',
      photoSizeError: 'Image must be under 50 MB.',
      liveGps: 'Live GPS',
      locating: 'Locating...',
      usePlantB: 'Use Plant B GPS',
      manual: 'Manual',
      locationAcquired: (lat, lng) => `Location Acquired: ${lat}, ${lng}`,
      locationErrorPrefix: 'Location Error:',
      geoNotSupported: 'Geolocation is not supported in this browser.',
      manualHint: 'Enter site coordinates manually:',
      latitude: 'Latitude',
      longitude: 'Longitude',
      setLocationManually: 'Set Location Manually',
      invalidCoords: 'Please enter valid coordinates (Lat: -90 to 90, Lng: -180 to 180)',
      getHelpNow: 'Get Help Now',
      sendHazardReport: 'Send Hazard Report',
      locationRequiredHint: 'Tap "Use Plant B GPS" or "Live GPS" so responders know where you are.',
      hazards: {
        chemical: {
          label: 'Chemical / Gas',
          hint: 'Spill, fumes, splash',
          template:
            'Chemical spill or toxic gas leak detected on site. Workers nearby may have fume or eye/skin exposure.',
        },
        electrical: {
          label: 'Electrical / Arc',
          hint: 'Shock, live wire, panel',
          template:
            'High-voltage electric shock or arc flash incident near equipment. Power may still be live.',
        },
        machinery: {
          label: 'Machinery / Crush',
          hint: 'Forklift, conveyor, trap',
          template:
            'Worker trapped or crushed by industrial machinery or forklift. Emergency stop and urgent rescue needed.',
        },
        fire: {
          label: 'Fire / Smoke',
          hint: 'Flames, ignition, heat',
          template:
            'Active fire or heavy smoke inside plant work zone with personnel potentially nearby.',
        },
        medical: {
          label: 'Fall / Medical',
          hint: 'Collapse, cut, fracture',
          template:
            'Worker collapsed or fell from height with suspected trauma, chest pain, or breathing distress.',
        },
      },
    },
    safety: {
      heading: 'Immediate Danger? Call Dispatch Now',
      offlineNote: 'Works offline even if logged out or server is unreachable.',
    },
    help: {
      title: 'How to Use Rapid Response AI',
      subtitle: 'Multilingual industrial EHS triage and incident-routing guide',
      safetyLabel: 'Safety Boundary:',
      safetyBodyBefore:
        'Informational first-response bystander guidance only — not medical diagnosis, prescriptions, or a replacement for emergency dispatch. If anyone is in immediate danger, call local emergency services (',
      safetyBodyAfter: ') immediately.',
      quickStart: 'Quick Start Guide',
      steps: [
        {
          title: 'Choose Mode & Language',
          body: 'Select Emergency Now for active incidents or Report a Hazard for near-misses. Switch the whole interface between English and हिन्दी anytime from the header.',
        },
        {
          title: 'Report in 1–2 Taps (Voice, Card, or Text)',
          body: 'Use Tap to Speak Incident (or Record 15s Audio in noisy zones), tap a hazard card (Chemical / Gas, Electrical / Arc, Machinery / Crush, Fire / Smoke, or Fall / Medical), or type a brief description.',
        },
        {
          title: 'Attach Photo (Optional) & Location',
          body: 'Add a scene photo (JPEG, PNG, WebP, max 50 MB) from a safe distance. Use Live GPS, Use Plant B GPS (demo site), or Manual coordinates so emergency numbers and nearby facilities match your location.',
        },
        {
          title: 'Tap "Get Help Now" & Act Safely',
          body: 'Review severity, numbered stabilization steps, What NOT to Do warnings, matched site SOP guidance, and verified nearby facilities. Syncs directly to the EHS Control Room.',
        },
      ],
      exampleHeading: 'Example Walkthrough (Industrial EHS)',
      exampleScenario: 'Scenario: Chemical Fume Alert in Scrubber Bay #2',
      exampleBody:
        'A frontline worker selects Emergency Now, taps Chemical / Gas, and speaks in English or Hindi: "Strong ammonia fume leak near Scrubber Bay #2 valve."',
      exampleOutputLabel: 'Typical structured triage output:',
      exampleBullets: [
        'Severity: Critical (deterministic hazmat override even if AI times out)',
        'Immediate Actions: Evacuate upwind, notify site EHS officer, prepare localized dispatch (112 / 911 / 999 / 000)',
        'What NOT to Do: Do not enter enclosed fume zones without SCBA / air monitoring',
        'Site SOP & Resources: Matches relevant chemical spill SOP and shows grounded nearby facilities when available (never fabricated distances)',
      ],
      whatYouGet: "What You'll Get",
      features: [
        {
          title: 'Severity & Confidence',
          body: 'Critical, Severe, Moderate, or Minor with low-confidence safety escalation floor.',
        },
        {
          title: 'Action Checklist',
          body: 'Ordered first-response stabilization steps built for calm, rapid execution.',
        },
        {
          title: 'What NOT to Do',
          body: 'Explicit hazard warnings to prevent secondary injuries before responders arrive.',
        },
        {
          title: 'Matched Site SOP',
          body: 'Site-specific SOP code and directive aligned to the detected hazard category.',
        },
        {
          title: 'Verified Facilities',
          body: 'Nearby hospitals, fire rescue, or police from grounded lookup only (degrades cleanly if offline).',
        },
        {
          title: 'Follow-Up & Export',
          body: 'Clarifying quick-reply chips, contextual follow-up chat, and 1-click EHS report export.',
        },
      ],
      proTips: 'Pro Tips',
      tips: [
        'Use Record 15s Audio in noisy plant bays or when live speech recognition is unavailable.',
        'Only capture scene photos from a safe distance — never delay evacuation or emergency calls.',
        'Use Share Location & Summary for responder handoff and Export EHS Report for shift logs.',
        'Switch to Enterprise in the header for org login, site setup, BYOD Shift QR + PIN / phone allowlist, SOPs, and webhooks.',
      ],
    },
    analysis: {
      severitySuffix: 'Severity',
      copy: 'Copy',
      copied: 'Copied!',
      shareLocation: 'Share Location & Summary',
      exportReport: 'Export EHS Report',
      whatNotToDo: 'What NOT to Do',
      immediateSteps: 'Immediate Action Steps',
      nearbyResources: 'Nearby Emergency Resources',
      reportAnother: 'Report Another Incident',
    },
  },
  hi: {
    header: {
      subtitle: 'एपेक्स प्लांट B · बेंगलुरु · फ़ील्ड सहायता कियोस्क',
      fieldIntake: 'घटना रिपोर्ट',
      controlRoom: 'EHS कंट्रोल रूम',
      enterprise: 'एंटरप्राइज़',
      enterpriseTitle: 'एंटरप्राइज़ एडमिन, BYOD इनटेक और लॉगिन खोलें',
      helpAriaLabel: 'Rapid Response AI का उपयोग कैसे करें',
      helpTitle: 'उपयोग गाइड और सुरक्षा सीमाएँ',
      languageToggleAria: 'वेबसाइट भाषा चुनें',
    },
    app: {
      enterpriseBar: 'एंटरप्राइज़ मल्टी-टेनेंट मोड',
      backToKiosk: 'फ़ील्ड कियोस्क पर वापस जाएं',
      close: 'बंद करें',
      analyzingTitle: 'घटना का विश्लेषण और प्लांट SOP मिलान हो रहा है...',
      analyzingSubtitle: 'सुरक्षा वर्गीकरण और तुरंत आपातकालीन जाँच जारी है।',
      analysisFailed: 'विश्लेषण विफल हुआ',
      tryAgain: 'पुनः प्रयास करें',
    },
    form: {
      title: 'घटना की रिपोर्ट करें',
      subtitle: 'अंग्रेज़ी या हिन्दी में बोलें — या नीचे हुआ खतरा चुनें।',
      emergencyNow: 'तुरंत आपातकाल',
      reportHazard: 'खतरा रिपोर्ट करें',
      voiceLiveReady: 'लाइव वॉइस टाइपिंग · तैयार',
      voiceClipReady: '15 सेकंड ऑडियो क्लिप · स्वतः अनुवाद',
      tapToSpeak: 'घटना बोलने के लिए टैप करें',
      recordClip15s: 'ऑडियो रिकॉर्ड करें (15 से.)',
      listeningStop: 'सुन रहा है — रोकने के लिए टैप करें',
      stopRecording: (secs, max) => `रिकॉर्डिंग रोकें (${secs}s / ${max}s)`,
      record15sAudio: '15 से. ऑडियो रिकॉर्ड करें',
      stopAudio: 'ऑडियो रोकें',
      audioAttached: (label) => `ऑडियो संलग्न (${label}) — विश्लेषण के लिए तैयार`,
      audioUnavailable: 'इस ब्राउज़र में ऑडियो रिकॉर्डिंग उपलब्ध नहीं है। कृपया टाइप करें या कार्ड चुनें।',
      micDenied: 'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया खतरा कार्ड चुनें या टाइप करें।',
      dictationStopped: 'लाइव डिक्टेशन रुक गया। नीचे 15 सेकंड का ऑडियो रिकॉर्ड करें या टाइप करें।',
      remove: 'हटाएं',
      whatHappened: 'क्या हुआ? (1 टैप चुनें)',
      describeLabel: 'क्या हुआ बताएं',
      describeOptional: '(वैकल्पिक — आवाज़ रिकॉर्ड है)',
      describePlaceholder: 'जगह, खतरा, चोट, या प्रभावित कर्मचारियों की संख्या लिखें...',
      minCharsError: (remaining) => `कृपया कम से कम 10 अक्षर लिखें (${remaining} और ज़रूरी)।`,
      attachPhoto: 'घटना की फ़ोटो जोड़ें (वैकल्पिक)',
      photoHint: 'JPEG, PNG, WebP (अधिकतम 50MB)',
      photoTypeError: 'कृपया JPEG, PNG या WebP फ़ोटो अपलोड करें।',
      photoSizeError: 'फ़ोटो का आकार 50 MB से कम होना चाहिए।',
      liveGps: 'लाइव GPS',
      locating: 'लोकेशन खोज रहा है...',
      usePlantB: 'प्लांट B GPS',
      manual: 'मैन्युअल',
      locationAcquired: (lat, lng) => `लोकेशन मिल गई: ${lat}, ${lng}`,
      locationErrorPrefix: 'लोकेशन त्रुटि:',
      geoNotSupported: 'इस ब्राउज़र में GPS उपलब्ध नहीं है।',
      manualHint: 'साइट निर्देशांक (coordinates) मैन्युअल दर्ज करें:',
      latitude: 'अक्षांश (Latitude)',
      longitude: 'देशांतर (Longitude)',
      setLocationManually: 'लोकेशन सेट करें',
      invalidCoords: 'मान्य निर्देशांक दर्ज करें (Lat: -90 से 90, Lng: -180 से 180)',
      getHelpNow: 'अभी सहायता पाएं',
      sendHazardReport: 'खतरा रिपोर्ट भेजें',
      locationRequiredHint: '"प्लांट B GPS" या "लाइव GPS" दबाएं ताकि सहायता टीम आपकी जगह जान सके।',
      hazards: {
        chemical: {
          label: 'केमिकल / गैस',
          hint: 'रिसाव, धुआं, छींटे',
          template:
            'साइट पर केमिकल रिसाव या ज़हरीली गैस का पता चला है। पास के कर्मचारियों को धुएं या आंख/त्वचा का खतरा हो सकता है।',
        },
        electrical: {
          label: 'बिजली / करंट',
          hint: 'झटका, खुला तार, पैनल',
          template:
            'उपकरण के पास हाई-वोल्टेज बिजली का झटका या आर्क फ्लैश हुआ है। बिजली अभी भी चालू हो सकती है।',
        },
        machinery: {
          label: 'मशीन / फंसना',
          hint: 'फोर्कलिफ्ट, कन्वेयर',
          template:
            'कर्मचारी मशीन या फोर्कलिफ्ट में फंस गया या दब गया है। तुरंत इमरजेंसी स्टॉप और बचाव ज़रूरी है।',
        },
        fire: {
          label: 'आग / धुआं',
          hint: 'लपटें, चिंगारी, गर्मी',
          template:
            'प्लांट कार्यक्षेत्र में आग या घना धुआं फैल रहा है और पास में लोग मौजूद हो सकते हैं।',
        },
        medical: {
          label: 'गिरना / मेडिकल',
          hint: 'बेहोशी, कट, फ्रैक्चर',
          template:
            'कर्मचारी बेहोश होकर गिर गया या ऊंचाई से गिरा है; चोट, सीने में दर्द या सांस लेने में तकलीफ हो सकती है।',
        },
      },
    },
    safety: {
      heading: 'तुरंत खतरा? सीधे आपातकालीन सेवा को कॉल करें',
      offlineNote: 'ऑफ़लाइन भी काम करता है — लॉगिन या सर्वर बंद होने पर भी।',
    },
    help: {
      title: 'Rapid Response AI का उपयोग कैसे करें',
      subtitle: 'बहुभाषी औद्योगिक EHS सुरक्षा और आपातकालीन मार्गदर्शन गाइड',
      safetyLabel: 'सुरक्षा सीमा:',
      safetyBodyBefore:
        'यह केवल प्राथमिक सूचनात्मक मार्गदर्शन है — यह मेडिकल जांच, दवा की सलाह या आपातकालीन सेवा का विकल्प नहीं है। तुरंत खतरा होने पर स्थानीय आपातकालीन नंबर (',
      safetyBodyAfter: ') पर कॉल करें।',
      quickStart: 'तुरंत शुरुआत गाइड',
      steps: [
        {
          title: 'मोड और भाषा चुनें',
          body: 'सक्रिय घटना के लिए "तुरंत आपातकाल" या नियर-मिस के लिए "खतरा रिपोर्ट करें" चुनें। हेडर से कभी भी पूरी वेबसाइट English या हिन्दी में बदलें।',
        },
        {
          title: '1–2 टैप में रिपोर्ट करें (बोलकर, कार्ड से या लिखकर)',
          body: 'बोलने के लिए टैप करें (या शोर वाली जगह पर 15 से. ऑडियो रिकॉर्ड करें), खतरा कार्ड चुनें, या संक्षिप्त विवरण लिखें।',
        },
        {
          title: 'फ़ोटो (वैकल्पिक) और लोकेशन जोड़ें',
          body: 'सुरक्षित दूरी से फ़ोटो जोड़ें। सही आपातकालीन नंबर और पास के अस्पताल के लिए लाइव GPS, प्लांट B GPS या मैन्युअल लोकेशन चुनें।',
        },
        {
          title: '"अभी सहायता पाएं" दबाएं और सुरक्षित कार्रवाई करें',
          body: 'गंभीरता, क्रमबद्ध कदम, "क्या न करें" चेतावनियाँ, साइट SOP और सत्यापित नजदीकी सुविधाएं देखें। यह EHS कंट्रोल रूम में जुड़ जाता है।',
        },
      ],
      exampleHeading: 'उदाहरण (औद्योगिक EHS)',
      exampleScenario: 'परिस्थिति: स्क्रबर बे #2 में केमिकल गैस रिसाव',
      exampleBody:
        'कर्मचारी "तुरंत आपातकाल" चुनता है, "केमिकल / गैस" टैप करता है और हिन्दी या अंग्रेज़ी में बोलता है: "स्क्रबर बे #2 वाल्व के पास तेज़ गैस की बदबू और धुआं आ रहा है।"',
      exampleOutputLabel: 'मिलने वाला संरचित सुरक्षा मार्गदर्शन:',
      exampleBullets: [
        'गंभीरता: Critical (AI धीमा होने पर भी तुरंत सुरक्षा नियम लागू)',
        'तुरंत कदम: हवा की विपरीत दिशा में सुरक्षित निकलें, EHS अधिकारी को सूचित करें और 112 / 911 / 999 / 000 तैयार रखें',
        'क्या न करें: बिना SCBA या हवा जांच के बंद क्षेत्र में प्रवेश न करें',
        'साइट SOP व सुविधाएं: संबंधित SOP और उपलब्ध सत्यापित नजदीकी अस्पताल/फायर सेवा दिखाता है',
      ],
      whatYouGet: 'आपको क्या मिलेगा',
      features: [
        {
          title: 'गंभीरता और विश्वास स्तर',
          body: 'Critical, Severe, Moderate या Minor — कम विश्वास होने पर स्वतः उच्च सुरक्षा चेतावनी।',
        },
        {
          title: 'कार्रवाई चेकलिस्ट',
          body: 'शांत और तेज़ कार्रवाई के लिए क्रमबद्ध प्राथमिक सुरक्षा कदम।',
        },
        {
          title: 'क्या न करें',
          body: 'बचाव टीम आने से पहले दूसरी चोट रोकने के लिए स्पष्ट चेतावनियाँ।',
        },
        {
          title: 'साइट SOP मिलान',
          body: 'खतरे की श्रेणी से जुड़ा साइट का SOP कोड और निर्देश।',
        },
        {
          title: 'सत्यापित सुविधाएं',
          body: 'पास के अस्पताल, फायर ब्रिगेड या पुलिस की सत्यापित जानकारी।',
        },
        {
          title: 'फ़ॉलो-अप और रिपोर्ट',
          body: 'त्वरित प्रश्न चैट और 1-क्लिक EHS रिपोर्ट एक्सपोर्ट।',
        },
      ],
      proTips: 'उपयोगी सुझाव',
      tips: [
        'ज़्यादा शोर वाली मशीनों के पास "15 से. ऑडियो रिकॉर्ड करें" का उपयोग करें।',
        'फ़ोटो हमेशा सुरक्षित दूरी से ही लें — कॉल या सुरक्षित निकासी में देरी न करें।',
        'टीम को भेजने के लिए "लोकेशन और सारांश शेयर करें" और लॉग के लिए "EHS रिपोर्ट एक्सपोर्ट" का उपयोग करें।',
        'ऑर्ग लॉगिन, साइट सेटअप, Shift QR + PIN, allowlist, SOP और वेबहुक के लिए हेडर में "एंटरप्राइज़" खोलें।',
      ],
    },
    analysis: {
      severitySuffix: 'गंभीरता',
      copy: 'कॉपी करें',
      copied: 'कॉपी हो गया!',
      shareLocation: 'लोकेशन और सारांश शेयर करें',
      exportReport: 'EHS रिपोर्ट एक्सपोर्ट',
      whatNotToDo: 'क्या न करें',
      immediateSteps: 'तुरंत कार्रवाई के कदम',
      nearbyResources: 'नज़दीकी आपातकालीन सुविधाएं',
      reportAnother: 'नई घटना रिपोर्ट करें',
    },
  },
};
