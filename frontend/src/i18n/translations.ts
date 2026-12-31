/**
 * UI Translations (Plain English & Everyday Hindi)
 *
 * Lightweight zero-dependency i18n dictionary powering the instant `EN | हिन्दी`
 * language toggle without separate websites or page reloads. Uses simple,
 * everyday words suited for high-stress plant-floor situations.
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
      subtitle: 'Plant B · Bengaluru · Safety Help',
      fieldIntake: 'Report Help',
      controlRoom: 'Control Room',
      enterprise: 'Admin',
      enterpriseTitle: 'Open Team Login, Site Setup, Approved Phones & Shift QR',
      helpAriaLabel: 'How to use Rapid Response AI',
      helpTitle: 'Quick Guide & Safety Info',
      languageToggleAria: 'Choose language',
    },
    app: {
      enterpriseBar: 'Admin & Team Mode',
      backToKiosk: 'Back to Reporting',
      close: 'Close',
      analyzingTitle: 'Checking Safety Steps...',
      analyzingSubtitle: 'Matching your report with the right plant safety guide.',
      analysisFailed: 'Could Not Check Report',
      tryAgain: 'Try Again',
    },
    form: {
      title: 'Report an Incident',
      subtitle: 'Speak in English or Hindi — or tap what happened below.',
      emergencyNow: 'Emergency Now',
      reportHazard: 'Report a Hazard',
      voiceLiveReady: 'Voice Ready',
      voiceClipReady: '15s Voice Clip Ready',
      tapToSpeak: 'Tap to Speak',
      recordClip15s: 'Record Voice (15s)',
      listeningStop: 'Listening — Tap to Stop',
      stopRecording: (secs, max) => `Stop Recording (${secs}s / ${max}s)`,
      record15sAudio: 'Record 15s Audio',
      stopAudio: 'Stop Audio',
      audioAttached: (label) => `Voice note added (${label}) — ready to send`,
      audioUnavailable: 'Voice recording is not available here. Please type or tap a box below.',
      micDenied: 'Microphone access blocked. Please tap a box below or type.',
      dictationStopped: 'Voice input stopped. Record a 15s note or type below.',
      remove: 'Remove',
      whatHappened: 'What happened? (Tap 1)',
      describeLabel: 'Describe What Happened',
      describeOptional: '(optional — voice added)',
      describePlaceholder: 'Where did it happen? Is anyone hurt? How many people are there?',
      minCharsError: (remaining) => `Please type at least 10 characters (${remaining} more needed).`,
      attachPhoto: 'Add a photo (optional)',
      photoHint: 'JPEG, PNG, WebP (max 50MB)',
      photoTypeError: 'Please upload a JPEG, PNG, or WebP photo.',
      photoSizeError: 'Photo must be under 50 MB.',
      liveGps: 'Live GPS',
      locating: 'Finding location...',
      usePlantB: 'Use Plant B GPS',
      manual: 'Manual',
      locationAcquired: (lat, lng) => `Location Acquired: ${lat}, ${lng}`,
      locationErrorPrefix: 'Location Error:',
      geoNotSupported: 'GPS is not available in this browser.',
      manualHint: 'Enter location numbers manually:',
      latitude: 'Latitude',
      longitude: 'Longitude',
      setLocationManually: 'Set Location Manually',
      invalidCoords: 'Please enter valid numbers (Lat: -90 to 90, Lng: -180 to 180)',
      getHelpNow: 'Get Help Now',
      sendHazardReport: 'Send Hazard Report',
      locationRequiredHint: 'Tap "Use Plant B GPS" or "Live GPS" so help can find you.',
      hazards: {
        chemical: {
          label: 'Gas or Chemical',
          hint: 'Leak, smell, spill',
          template:
            'Gas leak or chemical spill detected on site. Nearby workers may smell fumes or have eye/skin exposure.',
        },
        electrical: {
          label: 'Electric Shock',
          hint: 'Shock, live wire',
          template:
            'Electric shock or live-wire incident near a panel or machine. Power may still be on.',
        },
        machinery: {
          label: 'Machine Accident',
          hint: 'Forklift, trapped',
          template:
            'Worker trapped or hit by a machine or forklift. Emergency stop and urgent help needed.',
        },
        fire: {
          label: 'Fire or Smoke',
          hint: 'Flames, heavy smoke',
          template:
            'Fire or heavy smoke inside the work area with people nearby.',
        },
        medical: {
          label: 'Injury or Collapse',
          hint: 'Fall, cut, fainting',
          template:
            'Worker fell or collapsed with possible injury, chest pain, or trouble breathing.',
        },
      },
    },
    safety: {
      heading: 'Immediate Danger? Call Dispatch Now',
      offlineNote: 'Works offline even if logged out or server is unreachable.',
    },
    help: {
      title: 'How to Use Rapid Response AI',
      subtitle: 'Simple step-by-step guide for plant safety help',
      safetyLabel: 'Important:',
      safetyBodyBefore:
        'This gives quick first-step safety tips only — it is not a doctor or a replacement for emergency calls. If someone is in immediate danger, call ',
      safetyBodyAfter: ' right away.',
      quickStart: 'Quick Start',
      steps: [
        {
          title: 'Pick Emergency or Hazard',
          body: 'Choose Emergency Now if someone needs help right away, or Report a Hazard for an unsafe spot. Switch between English and हिन्दी anytime in the top bar.',
        },
        {
          title: 'Speak, Tap, or Type',
          body: 'Tap to Speak (or Record 15s Audio in loud areas), tap one of the 5 simple boxes (Gas or Chemical, Electric Shock, Machine Accident, Fire or Smoke, Injury or Collapse), or type what happened.',
        },
        {
          title: 'Add a Photo & Location',
          body: 'Take a photo only from a safe distance. Pick Live GPS, Use Plant B GPS, or Manual location so the right emergency number and nearby hospitals show up.',
        },
        {
          title: 'Tap "Get Help Now"',
          body: 'Read the simple checklist, What NOT to Do warnings, plant safety guide, and nearby help links. Your report also appears in the Control Room.',
        },
      ],
      exampleHeading: 'Example',
      exampleScenario: 'Scenario: Strong Gas Smell in Bay #2',
      exampleBody:
        'A worker picks Emergency Now, taps Gas or Chemical, and says: "Strong gas smell near Bay 2 valve."',
      exampleOutputLabel: 'What shows up in seconds:',
      exampleBullets: [
        'Level: Critical (always treated as urgent, even if internet is slow)',
        'Do first: Move away upwind, tell your supervisor, and call 112 / 911 / 999 / 000',
        'What NOT to Do: Do not go into closed areas with fumes without breathing gear',
        'Plant Guide & Help: Shows the matching plant safety steps and verified nearby help',
      ],
      whatYouGet: "What You'll Get",
      features: [
        {
          title: 'Urgency Level',
          body: 'Clear Critical, Severe, Moderate, or Minor label so everyone knows how fast to act.',
        },
        {
          title: 'Simple Checklist',
          body: 'Short numbered steps telling you what to do first.',
        },
        {
          title: 'What NOT to Do',
          body: 'Warnings that help stop a second injury.',
        },
        {
          title: 'Plant Safety Guide',
          body: 'Matching site instructions for that type of hazard.',
        },
        {
          title: 'Nearby Help',
          body: 'Verified nearby hospitals, fire, or police when available.',
        },
        {
          title: 'Follow-Up & Save',
          body: 'Quick follow-up questions and 1-tap report export.',
        },
      ],
      proTips: 'Helpful Tips',
      tips: [
        'In noisy areas, tap Record 15s Audio instead of live voice typing.',
        'Stay safe first — take photos only from a safe distance.',
        'Use Share Location & Summary to send details fast, or Export EHS Report to save a copy.',
        'Open Admin in the top bar for team sign-in, plant setup, approved phone numbers, and shift QR codes.',
      ],
    },
    analysis: {
      severitySuffix: 'Level',
      copy: 'Copy',
      copied: 'Copied!',
      shareLocation: 'Share Location & Summary',
      exportReport: 'Export EHS Report',
      whatNotToDo: 'What NOT to Do',
      immediateSteps: 'What To Do First',
      nearbyResources: 'Nearby Help',
      reportAnother: 'Report Another Incident',
    },
  },
  hi: {
    header: {
      subtitle: 'प्लांट B · बेंगलुरु · सुरक्षा मदद',
      fieldIntake: 'रिपोर्ट करें',
      controlRoom: 'कंट्रोल रूम',
      enterprise: 'एडमिन',
      enterpriseTitle: 'टीम लॉगिन, प्लांट सेटअप, अप्रूव्ड फ़ोन और शिफ्ट QR खोलें',
      helpAriaLabel: 'Rapid Response AI का उपयोग कैसे करें',
      helpTitle: 'आसान गाइड और सुरक्षा जानकारी',
      languageToggleAria: 'भाषा चुनें',
    },
    app: {
      enterpriseBar: 'एडमिन और टीम मोड',
      backToKiosk: 'रिपोर्ट पेज पर लौटें',
      close: 'बंद करें',
      analyzingTitle: 'सुरक्षा कदम देख रहे हैं...',
      analyzingSubtitle: 'आपकी रिपोर्ट के हिसाब से सही प्लांट गाइड ढूंढी जा रही है।',
      analysisFailed: 'रिपोर्ट नहीं देख पाए',
      tryAgain: 'फिर से कोशिश करें',
    },
    form: {
      title: 'हादसे की रिपोर्ट करें',
      subtitle: 'हिन्दी या अंग्रेज़ी में बोलें — या नीचे चुनें कि क्या हुआ।',
      emergencyNow: 'तुरंत मदद चाहिए',
      reportHazard: 'खतरा बताएं',
      voiceLiveReady: 'माइक तैयार है',
      voiceClipReady: '15 सेकंड वॉइस नोट तैयार',
      tapToSpeak: 'बोलने के लिए टैप करें',
      recordClip15s: 'आवाज़ रिकॉर्ड करें (15 से.)',
      listeningStop: 'सुन रहे हैं — रोकने के लिए टैप करें',
      stopRecording: (secs, max) => `रिकॉर्डिंग रोकें (${secs}s / ${max}s)`,
      record15sAudio: '15 से. आवाज़ रिकॉर्ड करें',
      stopAudio: 'रोकें',
      audioAttached: (label) => `आवाज़ जुड़ गई (${label}) — भेजने के लिए तैयार`,
      audioUnavailable: 'यहाँ आवाज़ रिकॉर्ड नहीं हो सकती। नीचे लिखें या कार्ड चुनें।',
      micDenied: 'माइक की अनुमति बंद है। नीचे कार्ड चुनें या लिखें।',
      dictationStopped: 'वॉइस टाइपिंग रुक गई। 15 सेकंड का ऑडियो रिकॉर्ड करें या लिखें।',
      remove: 'हटाएं',
      whatHappened: 'क्या हुआ? (1 चुनें)',
      describeLabel: 'क्या हुआ लिखें',
      describeOptional: '(ज़रूरी नहीं — आवाज़ जुड़ी है)',
      describePlaceholder: 'कहाँ हुआ? क्या किसी को चोट लगी है? कितने लोग वहाँ हैं?',
      minCharsError: (remaining) => `कृपया कम से कम 10 अक्षर लिखें (${remaining} और लिखें)।`,
      attachPhoto: 'फ़ोटो जोड़ें (ज़रूरी नहीं)',
      photoHint: 'JPEG, PNG, WebP (अधिकतम 50MB)',
      photoTypeError: 'कृपया JPEG, PNG या WebP फ़ोटो डालें।',
      photoSizeError: 'फ़ोटो 50 MB से छोटी होनी चाहिए।',
      liveGps: 'लाइव GPS',
      locating: 'जगह ढूंढ रहे हैं...',
      usePlantB: 'प्लांट B लोकेशन',
      manual: 'हाथ से डालें',
      locationAcquired: (lat, lng) => `लोकेशन मिल गई: ${lat}, ${lng}`,
      locationErrorPrefix: 'लोकेशन में दिक्कत:',
      geoNotSupported: 'इस ब्राउज़र में GPS नहीं चलता।',
      manualHint: 'जगह के नंबर हाथ से डालें:',
      latitude: 'लैटिट्यूड (Latitude)',
      longitude: 'लॉन्जिट्यूड (Longitude)',
      setLocationManually: 'लोकेशन सेट करें',
      invalidCoords: 'सही नंबर डालें (Lat: -90 से 90, Lng: -180 से 180)',
      getHelpNow: 'अभी मदद पाएं',
      sendHazardReport: 'खतरा रिपोर्ट भेजें',
      locationRequiredHint: '"प्लांट B लोकेशन" या "लाइव GPS" दबाएं ताकि मदद आप तक पहुँच सके।',
      hazards: {
        chemical: {
          label: 'गैस या केमिकल',
          hint: 'लीक, बदबू, छींटे',
          template:
            'जगह पर गैस लीक या केमिकल फैल गया है। पास के लोगों को बदबू या आंख/त्वचा का खतरा हो सकता है।',
        },
        electrical: {
          label: 'बिजली का झटका',
          hint: 'करंट, खुला तार',
          template:
            'पैनल या मशीन के पास बिजली का झटका या खुला तार है। बिजली अभी चालू हो सकती है।',
        },
        machinery: {
          label: 'मशीन हादसा',
          hint: 'फोर्कलिफ्ट, फंसना',
          template:
            'कर्मचारी मशीन या फोर्कलिफ्ट में फंस गया या टकरा गया है। तुरंत मशीन रोकें और मदद भेजें।',
        },
        fire: {
          label: 'आग या धुआं',
          hint: 'लपटें, घना धुआं',
          template:
            'काम की जगह पर आग या बहुत धुआं है और पास में लोग हो सकते हैं।',
        },
        medical: {
          label: 'चोट या बेहोशी',
          hint: 'गिरना, कट, चक्कर',
          template:
            'कर्मचारी गिर गया या बेहोश हो गया है; चोट, सीने में दर्द या सांस की तकलीफ हो सकती है।',
        },
      },
    },
    safety: {
      heading: 'तुरंत खतरा है? सीधे कॉल करें',
      offlineNote: 'बिना लॉगिन और बिना इंटरनेट के भी कॉल लगती है।',
    },
    help: {
      title: 'Rapid Response AI कैसे इस्तेमाल करें',
      subtitle: 'प्लांट सुरक्षा मदद के लिए आसान गाइड',
      safetyLabel: 'ज़रूरी बात:',
      safetyBodyBefore:
        'यह सिर्फ शुरुआती सुरक्षा सलाह देता है — यह डॉक्टर या आपातकालीन कॉल का विकल्प नहीं है। तुरंत खतरा होने पर ',
      safetyBodyAfter: ' पर तुरंत कॉल करें।',
      quickStart: 'आसान शुरुआत',
      steps: [
        {
          title: 'आपातकाल या खतरा चुनें',
          body: 'तुरंत मदद चाहिए तो "तुरंत मदद चाहिए" चुनें, या असुरक्षित जगह बताने के लिए "खतरा बताएं" चुनें। ऊपर से कभी भी English या हिन्दी बदल सकते हैं।',
        },
        {
          title: 'बोलें, चुनें या लिखें',
          body: 'बोलने के लिए टैप करें (या शोर में 15 से. आवाज़ रिकॉर्ड करें), नीचे 5 बॉक्स में से 1 चुनें, या लिखें।',
        },
        {
          title: 'फ़ोटो और लोकेशन जोड़ें',
          body: 'फ़ोटो सिर्फ दूर से सुरक्षित रहकर लें। सही नंबर और पास के अस्पताल के लिए लाइव GPS या प्लांट B लोकेशन चुनें।',
        },
        {
          title: '"अभी मदद पाएं" दबाएं',
          body: 'सीधे-साधे कदम, "ये बिल्कुल न करें" चेतावनियाँ, प्लांट गाइड और नज़दीकी मदद देखें। यह कंट्रोल रूम में भी दिखेगा।',
        },
      ],
      exampleHeading: 'उदाहरण',
      exampleScenario: 'मान लें: बे #2 में तेज़ गैस की बदबू है',
      exampleBody:
        'कर्मचारी "तुरंत मदद चाहिए" चुनता है, "गैस या केमिकल" दबाता है और बोलता है: "बे 2 वाल्व के पास बहुत तेज़ गैस की बदबू है।"',
      exampleOutputLabel: 'कुछ ही सेकंड में क्या मिलेगा:',
      exampleBullets: [
        'स्तर: Critical (नेट धीमा होने पर भी तुरंत गंभीर माना जाएगा)',
        'पहले करें: हवा से उल्टी तरफ सुरक्षित निकलें, सुपरवाइज़र को बताएं और 112 / 911 / 999 / 000 पर कॉल करें',
        'ये न करें: बिना सेफ्टी मास्क के बंद कमरे में न जाएं',
        'प्लांट गाइड व मदद: इस खतरे की प्लांट गाइड और पास के सही अस्पताल दिखाता है',
      ],
      whatYouGet: 'आपको क्या मिलेगा',
      features: [
        {
          title: 'कितना गंभीर है',
          body: 'Critical, Severe, Moderate या Minor — ताकि सबको तुरंत समझ आए।',
        },
        {
          title: 'आसान चेकलिस्ट',
          body: 'छोटे-छोटे कदम कि पहले क्या करना है।',
        },
        {
          title: 'ये बिल्कुल न करें',
          body: 'दूसरी चोट से बचने के लिए साफ चेतावनियाँ।',
        },
        {
          title: 'प्लांट सुरक्षा गाइड',
          body: 'उस खतरे के लिए आपके प्लांट के सही निर्देश।',
        },
        {
          title: 'नज़दीकी मदद',
          body: 'उपलब्ध होने पर पास के अस्पताल, फायर ब्रिगेड या पुलिस।',
        },
        {
          title: 'सवाल व सेव रिपोर्ट',
          body: 'अगले सवाल पूछें और 1 टैप में रिपोर्ट सेव करें।',
        },
      ],
      proTips: 'काम के सुझाव',
      tips: [
        'मशीनों के शोर में "15 से. आवाज़ रिकॉर्ड करें" इस्तेमाल करें।',
        'पहले खुद सुरक्षित रहें — फ़ोटो हमेशा दूर से लें।',
        'डिटेल भेजने के लिए "लोकेशन और सारांश शेयर करें" दबाएं।',
        'टीम लॉगिन, प्लांट सेटअप, अप्रूव्ड फ़ोन नंबर और शिफ्ट QR के लिए ऊपर "एडमिन" खोलें।',
      ],
    },
    analysis: {
      severitySuffix: 'स्तर',
      copy: 'कॉपी करें',
      copied: 'कॉपी हो गया!',
      shareLocation: 'लोकेशन और सारांश शेयर करें',
      exportReport: 'रिपोर्ट सेव करें',
      whatNotToDo: 'ये बिल्कुल न करें',
      immediateSteps: 'पहले क्या करें',
      nearbyResources: 'नज़दीकी मदद',
      reportAnother: 'नई रिपोर्ट करें',
    },
  },
};
