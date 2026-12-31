export const supportedLocales = {
  af: ['af'], // Afrikaans
  am: ['am'], // Amharic
  ar: [
    // Arabic
    'ar',
    'ar-AE', // United Arab Emirates
    'ar-EG', // Egypt
    'ar-LB', // Lebanon
    'ar-MA', // Morocco
    'ar-OM', // Oman
    'ar-SA', // Saudi Arabia
  ],
  az: ['az'], // Azerbaijani
  be: ['be'], // Belarusian
  bg: ['bg'], // Bulgarian
  bn: ['bn'], // Bengali
  bs: ['bs'], // Bosnian
  ca: [
    // Catalan
    'ca',
    'ca-ES', // Spain
  ],
  cnr: ['cnr'], // Montenegrin
  cs: ['cs'], // Czech
  cy: ['cy'], // Welsh
  da: ['da'], // Danish
  de: [
    // German
    'de',
    'de-DE', // Germany
    'de-AT', // Austria
    'de-CH', // Switzerland
  ],
  el: [
    // Greek
    'el',
    'el-GR', // Greece
    'el-CY', // Cyprus
  ],
  en: [
    // English
    'en',
    'en-AU', // Australia
    'en-CA', // Canada
    'en-GB', // United Kingdom
    'en-MX', // Mexico
    'en-NZ', // New Zealand
    'en-US', // United States
  ],
  eo: ['eo'], // Esperanto
  es: [
    // Spanish
    'es',
    'es-ES', // Spain
    'es-419', // Latin America
    'es-AR', // Argentina
    'es-CL', // Chile
    'es-CO', // Colombia
    'es-MX', // Mexico
    'es-PE', // Peru
    'es-US', // United States
    'es-VE', // Venezuela
  ],
  et: ['et'], // Estonian
  eu: [
    // Basque
    'eu',
    'eu-ES', // Spain
  ],
  fa: ['fa'], // Persian
  fi: ['fi'], // Finnish
  fil: ['fil'], // Filipino
  fr: [
    // French
    'fr',
    'fr-FR', // France
    'fr-BE', // Belgium
    'fr-CM', // Cameroon
    'fr-CA', // Canada
    'fr-CH', // Switzerland
    'fr-SN', // Senegal
  ],
  ga: ['ga'], // Irish
  gl: [
    // Galician
    'gl',
    'gl-ES', // Spain
  ],
  grc: ['grc'], // Ancient Greek
  gu: ['gu'], // Gujarati
  ha: ['ha'], // Hausa
  hi: ['hi'], // Hindi
  he: ['he'], // Hebrew
  hr: ['hr'], // Croatian
  hu: ['hu'], // Hungarian
  hy: ['hy'], // Armenian
  id: ['id'], // Indonesian
  ig: ['ig'], // Igbo
  is: ['is'], // Icelandic
  it: [
    // Italian
    'it',
    'it-IT', // Italy
    'it-CH', // Switzerland
  ],
  ja: ['ja'], // Japanese
  ka: ['ka'], // Georgian
  kk: ['kk'], // Kazakh
  kn: ['kn'], // Kannada
  ko: ['ko'], // Korean
  la: ['la'], // Latin
  lt: ['lt'], // Lithuanian
  lv: ['lv'], // Latvian
  mk: ['mk'], // Macedonian
  ml: ['ml'], // Malayalam
  mn: ['mn'], // Mongolian
  mr: ['mr'], // Marathi
  ms: ['ms'], // Malay
  my: ['my'], // Burmese
  nl: [
    // Dutch
    'nl',
    'nl-NL', // Netherlands
    'nl-BE', // Belgium
  ],
  nb: [
    // Norwegian Bokmål
    'nb',
    'nb-NO', // Norway
  ],
  no: [
    // Norwegian
    'no',
    'no-NO', // Norway
  ],
  nn: [
    // Norwegian Nynorsk
    'nn',
    'nn-NO', // Norway
  ],
  pa: ['pa'], // Punjabi
  pl: ['pl'], // Polish
  pt: [
    // Portuguese
    'pt',
    'pt-BR', // Brazil
    'pt-PT', // Portugal
  ],
  ro: ['ro'], // Romanian
  ru: ['ru'], // Russian
  sk: ['sk'], // Slovak
  sl: ['sl'], // Slovenian
  so: ['so'], // Somali
  sq: ['sq'], // Albanian
  sr: [
    // Serbian
    'sr',
    'sr-Latn', // Latin script
  ],
  sv: ['sv'], // Swedish
  sw: [
    // Swahili
    'sw',
    'sw-KE', // Kenya
    'sw-TZ', // Tanzania
  ],
  ta: ['ta'], // Tamil
  te: ['te'], // Telugu
  th: ['th'], // Thai
  tl: ['tl'], // Tagalog
  tr: ['tr'], // Turkish
  uk: ['uk'], // Ukrainian
  ur: ['ur'], // Urdu
  uz: ['uz'], // Uzbek
  vi: ['vi'], // Vietnamese
  yo: ['yo'], // Yoruba
  zgh: ['zgh'], // Standard Moroccan Tamazight
  zh: [
    // Chinese
    'zh',
    'zh-CN', // China
    'zh-Hans', // Simplified Chinese
    'zh-Hant', // Traditional Chinese
    'zh-HK', // Hong Kong
    'zh-SG', // Singapore
    'zh-TW', // Taiwan
  ],
  // Experimental custom locales
  // (possible custom locales, qaa-qtz)
  // Do not use unless you are prepared for strange results
  qbr: ['qbr'],
} as {
  [language: string]: string[];
};
