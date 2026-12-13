export const languages = { en: 'English', hi: 'हिन्दी', pa: 'ਪੰਜਾਬੀ' }
export type Language = keyof typeof languages

export const actions = {
  en: ['Choose your language', 'Start', 'Later', 'Back', 'Next', 'Finish', 'Open', 'Step', 'Close guide'],
  hi: ['अपनी भाषा चुनें', 'शुरू करें', 'बाद में', 'पीछे', 'आगे', 'पूरा करें', 'खोलें', 'चरण', 'गाइड बंद करें'],
  pa: ['ਆਪਣੀ ਭਾਸ਼ਾ ਚੁਣੋ', 'ਸ਼ੁਰੂ ਕਰੋ', 'ਬਾਅਦ ਵਿੱਚ', 'ਪਿੱਛੇ', 'ਅੱਗੇ', 'ਸਮਾਪਤ', 'ਖੋਲ੍ਹੋ', 'ਪੜਾਅ', 'ਗਾਈਡ ਬੰਦ ਕਰੋ'],
} as const

type Lesson = { path?: string; target?: string } & Record<Language, [heading: string, instruction: string]>
export const lessons: Lesson[] = [
  {
    en: ['Find your way around', 'Choose a section on the left. Each record opens in a tab at the top. Use Search records to find a record. This guide never submits anything for you.'],
    hi: ['काम कहाँ से शुरू करें', 'बाईं ओर से विभाग चुनें। हर रिकॉर्ड ऊपर एक टैब में खुलता है। रिकॉर्ड ढूँढने के लिए Search records दबाएँ। गाइड अपने आप कुछ जमा नहीं करती।'],
    pa: ['ਕੰਮ ਕਿੱਥੋਂ ਸ਼ੁਰੂ ਕਰੀਏ', 'ਖੱਬੇ ਪਾਸੇ ਆਪਣਾ ਭਾਗ ਚੁਣੋ। ਹਰ ਰਿਕਾਰਡ ਉੱਪਰ ਇੱਕ ਟੈਬ ਵਿੱਚ ਖੁੱਲ੍ਹਦਾ ਹੈ। ਰਿਕਾਰਡ ਲੱਭਣ ਲਈ Search records ਦਬਾਓ। ਗਾਈਡ ਆਪਣੇ ਆਪ ਕੁਝ ਜਮ੍ਹਾਂ ਨਹੀਂ ਕਰਦੀ।'],
  },
  {
    path: '/tasks',
    en: ['Check your work for today', 'Look at Due and Priority. Start with overdue or urgent work. If a task has a linked record, select the row to open it.'],
    hi: ['आज का काम देखें', 'Due में आखिरी तारीख और Priority में काम की अहमियत देखें। देरी वाले या ज़रूरी काम पहले करें। रिकॉर्ड जुड़ा हो तो उसे खोलने के लिए काम पर दबाएँ।'],
    pa: ['ਅੱਜ ਦਾ ਕੰਮ ਦੇਖੋ', 'Due ਵਿੱਚ ਆਖ਼ਰੀ ਤਾਰੀਖ ਤੇ Priority ਵਿੱਚ ਕੰਮ ਦੀ ਤਰਜੀਹ ਦੇਖੋ। ਲੇਟ ਜਾਂ ਜ਼ਰੂਰੀ ਕੰਮ ਪਹਿਲਾਂ ਕਰੋ। ਜੇ ਰਿਕਾਰਡ ਜੁੜਿਆ ਹੈ ਤਾਂ ਉਸ ਨੂੰ ਖੋਲ੍ਹਣ ਲਈ ਕੰਮ ਉੱਤੇ ਦਬਾਓ।'],
  },
  {
    path: '/enquiries',
    en: ['Check before adding an enquiry', 'Search by phone or company. Compare the request and check the owner before replying. For the same request, use Interactions to record the follow-up.'],
    hi: ['नई पूछताछ दर्ज करने से पहले जाँचें', 'फ़ोन नंबर या कंपनी खोजें। जवाब देने से पहले माँग और ज़िम्मेदार व्यक्ति देखें। वही माँग हो तो पुराना रिकॉर्ड खोलकर Interactions में बातचीत लिखें।'],
    pa: ['ਨਵੀਂ ਪੁੱਛਗਿੱਛ ਦਰਜ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਜਾਂਚੋ', 'ਫ਼ੋਨ ਨੰਬਰ ਜਾਂ ਕੰਪਨੀ ਲੱਭੋ। ਜਵਾਬ ਦੇਣ ਤੋਂ ਪਹਿਲਾਂ ਮੰਗ ਅਤੇ ਜ਼ਿੰਮੇਵਾਰ ਵਿਅਕਤੀ ਦੇਖੋ। ਉਹੀ ਮੰਗ ਹੋਵੇ ਤਾਂ ਪੁਰਾਣਾ ਰਿਕਾਰਡ ਖੋਲ੍ਹ ਕੇ Interactions ਵਿੱਚ ਗੱਲਬਾਤ ਲਿਖੋ।'],
  },
  {
    path: '/enquiries',
    target: '[data-hold-control]',
    en: ['Keep a delayed job visible', 'Open the enquiry. Choose its work stage. If work stops, tick On hold, enter the reason and next review date, then choose Save labels. Find these jobs under On hold.'],
    hi: ['रुके हुए काम का ध्यान रखें', 'पूछताछ खोलकर Work stage चुनें। काम रुक जाए तो On hold पर टिक करें। वजह और अगली जाँच की तारीख भरकर Save labels दबाएँ। ऐसे काम On hold में मिलेंगे।'],
    pa: ['ਰੁਕੇ ਹੋਏ ਕੰਮ ਦਾ ਧਿਆਨ ਰੱਖੋ', 'ਪੁੱਛਗਿੱਛ ਖੋਲ੍ਹ ਕੇ Work stage ਚੁਣੋ। ਕੰਮ ਰੁਕ ਜਾਵੇ ਤਾਂ On hold ਉੱਤੇ ਟਿੱਕ ਕਰੋ। ਕਾਰਨ ਤੇ ਅਗਲੀ ਜਾਂਚ ਦੀ ਤਾਰੀਖ ਭਰ ਕੇ Save labels ਦਬਾਓ। ਇਹ ਕੰਮ On hold ਵਿੱਚ ਮਿਲਣਗੇ।'],
  },
  {
    path: '/quotations',
    en: ['Review a quotation', 'Check the customer, model, quantity and taxes. A draft can be edited. Submit only when authorised. Never submit a real quotation for practice.'],
    hi: ['कोटेशन जाँचें', 'ग्राहक, मॉडल, मात्रा और टैक्स मिलाएँ। ड्राफ़्ट बदला जा सकता है। अनुमति मिलने पर ही Submit दबाएँ। अभ्यास के लिए असली कोटेशन जमा न करें।'],
    pa: ['ਕੋਟੇਸ਼ਨ ਦੀ ਜਾਂਚ ਕਰੋ', 'ਗਾਹਕ, ਮਾਡਲ, ਮਾਤਰਾ ਅਤੇ ਟੈਕਸ ਮਿਲਾਓ। ਡਰਾਫ਼ਟ ਬਦਲ ਸਕਦੇ ਹੋ। ਮਨਜ਼ੂਰੀ ਮਿਲਣ ਉੱਤੇ ਹੀ Submit ਦਬਾਓ। ਅਭਿਆਸ ਲਈ ਅਸਲੀ ਕੋਟੇਸ਼ਨ ਜਮ੍ਹਾਂ ਨਾ ਕਰੋ।'],
  },
  {
    path: '/inventory',
    en: ['Check stock before promising delivery', 'Check the warehouse and quantities already reserved. A stock figure alone does not reserve goods for a customer.'],
    hi: ['डिलीवरी का वादा करने से पहले स्टॉक देखें', 'गोदाम और पहले से बुक मात्रा जाँचें। सिर्फ़ स्टॉक देखने से ग्राहक के लिए माल बुक नहीं होता।'],
    pa: ['ਡਿਲੀਵਰੀ ਦਾ ਵਾਅਦਾ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਸਟਾਕ ਦੇਖੋ', 'ਗੋਦਾਮ ਅਤੇ ਪਹਿਲਾਂ ਤੋਂ ਬੁੱਕ ਮਾਤਰਾ ਦੇਖੋ। ਸਿਰਫ਼ ਸਟਾਕ ਦੇਖਣ ਨਾਲ ਗਾਹਕ ਲਈ ਮਾਲ ਬੁੱਕ ਨਹੀਂ ਹੁੰਦਾ।'],
  },
  {
    path: '/purchase-orders',
    en: ['Check incoming materials', 'Open the purchase order. Match the supplier, item and pending quantity against the delivery note before recording a receipt.'],
    hi: ['आया हुआ माल जाँचें', 'खरीद ऑर्डर खोलें। माल की एंट्री से पहले सप्लायर, सामान और बाकी मात्रा को डिलीवरी चालान से मिलाएँ।'],
    pa: ['ਆਇਆ ਮਾਲ ਜਾਂਚੋ', 'ਖਰੀਦ ਆਰਡਰ ਖੋਲ੍ਹੋ। ਮਾਲ ਦੀ ਐਂਟਰੀ ਤੋਂ ਪਹਿਲਾਂ ਸਪਲਾਇਰ, ਸਮਾਨ ਤੇ ਬਾਕੀ ਮਾਤਰਾ ਨੂੰ ਡਿਲੀਵਰੀ ਚਲਾਨ ਨਾਲ ਮਿਲਾਓ।'],
  },
  {
    path: '/invoices',
    en: ['Check the balance before following up', 'Open the invoice and check the outstanding amount. An invoice total alone does not tell you what is still due.'],
    hi: ['भुगतान माँगने से पहले बकाया देखें', 'बिल खोलकर बकाया रकम जाँचें। ग्राहक ने कुछ भुगतान पहले ही कर दिया हो सकता है।'],
    pa: ['ਭੁਗਤਾਨ ਮੰਗਣ ਤੋਂ ਪਹਿਲਾਂ ਬਕਾਇਆ ਦੇਖੋ', 'ਬਿੱਲ ਖੋਲ੍ਹ ਕੇ ਬਕਾਇਆ ਰਕਮ ਦੇਖੋ। ਗਾਹਕ ਕੁਝ ਭੁਗਤਾਨ ਪਹਿਲਾਂ ਹੀ ਕਰ ਚੁੱਕਾ ਹੋ ਸਕਦਾ ਹੈ।'],
  },
  {
    en: ['Work safely together', 'Show team lists others on a record. If someone saved first, copy your unsaved work before Reload. Use Guide at the top to repeat this walkthrough in any language.'],
    hi: ['मिलकर काम करें', 'Show team से देखें कि रिकॉर्ड किसने खोला है। किसी और ने पहले सेव किया हो तो Reload से पहले अपनी लिखी बातें कॉपी करें। गाइड दोबारा देखने के लिए ऊपर Guide दबाएँ।'],
    pa: ['ਮਿਲ ਕੇ ਕੰਮ ਕਰੋ', 'Show team ਨਾਲ ਦੇਖੋ ਕਿ ਰਿਕਾਰਡ ਕਿਸ ਨੇ ਖੋਲ੍ਹਿਆ ਹੈ। ਜੇ ਕਿਸੇ ਹੋਰ ਨੇ ਪਹਿਲਾਂ ਸੇਵ ਕੀਤਾ ਹੈ ਤਾਂ Reload ਤੋਂ ਪਹਿਲਾਂ ਆਪਣੀ ਲਿਖਤ ਕਾਪੀ ਕਰੋ। ਗਾਈਡ ਦੁਬਾਰਾ ਦੇਖਣ ਲਈ ਉੱਪਰ Guide ਦਬਾਓ।'],
  },
]
