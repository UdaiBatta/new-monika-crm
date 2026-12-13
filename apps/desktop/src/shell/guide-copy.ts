export const languages = { en: 'English', hi: 'हिन्दी', pa: 'ਪੰਜਾਬੀ' }
export type Language = keyof typeof languages

export const actions = {
  en: ['Choose your language', 'Start', 'Later', 'Back', 'Next', 'Finish', 'Open', 'Step', 'Close guide'],
  hi: ['अपनी भाषा चुनें', 'शुरू करें', 'बाद में', 'पीछे', 'आगे', 'पूरा करें', 'खोलें', 'चरण', 'गाइड बंद करें'],
  pa: ['ਆਪਣੀ ਭਾਸ਼ਾ ਚੁਣੋ', 'ਸ਼ੁਰੂ ਕਰੋ', 'ਬਾਅਦ ਵਿੱਚ', 'ਪਿੱਛੇ', 'ਅੱਗੇ', 'ਸਮਾਪਤ', 'ਖੋਲ੍ਹੋ', 'ਪੜਾਅ', 'ਗਾਈਡ ਬੰਦ ਕਰੋ'],
} as const


type Text = Record<Language, string>
const words = (en: string, hi: string, pa: string): Text => ({ en, hi, pa })
export type Tip = { selector: string; text: Text; route?: string }
const tip = (selector: string, en: string, hi: string, pa: string, route?: string): Tip =>
  ({ selector, text: words(en, hi, pa), ...(route && { route }) })
export type Lesson = { path: string; title: Text; tips: Tip[] }
const search = '.workspace .toolbar input[type="search"]'
const create = '.workspace .page-header .actions button'
const results = '.workspace .table-wrap thead'
export const intro = words('Find your way around', 'काम कहाँ से शुरू करें', 'ਕੰਮ ਕਿੱਥੋਂ ਸ਼ੁਰੂ ਕਰੀਏ')
export const holdTip = tip('[data-hold-control]', 'Tick On hold for delayed work. Enter the reason and next review date before saving. The current work stage stays in place.', 'काम रुकने पर On hold चुनें। सेव करने से पहले वजह और अगली तारीख भरें। काम का चरण वही रहेगा।', 'ਕੰਮ ਰੁਕਣ ਉੱਤੇ On hold ਚੁਣੋ। ਸੇਵ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਕਾਰਨ ਤੇ ਅਗਲੀ ਤਾਰੀਖ ਭਰੋ। ਕੰਮ ਦਾ ਪੜਾਅ ਉਹੀ ਰਹੇਗਾ।')
export const visit = words('Select the highlighted section or press Open for a guided tour. Next skips this section.', 'दिखाए गए भाग पर या खोलें पर दबाएँ। इस भाग को छोड़ने के लिए आगे दबाएँ।', 'ਦਿਖਾਏ ਭਾਗ ਉੱਤੇ ਜਾਂ ਖੋਲ੍ਹੋ ਉੱਤੇ ਦਬਾਓ। ਇਹ ਭਾਗ ਛੱਡਣ ਲਈ ਅੱਗੇ ਦਬਾਓ।')
export const unavailable = words('This control is not visible yet. Wait for the screen to load or choose Next.', 'यह विकल्प अभी नहीं दिख रहा। पेज खुलने दें या आगे दबाएँ।', 'ਇਹ ਚੋਣ ਅਜੇ ਨਹੀਂ ਦਿਸ ਰਹੀ। ਪੰਨਾ ਖੁੱਲ੍ਹਣ ਦਿਓ ਜਾਂ ਅੱਗੇ ਦਬਾਓ।')
export const blocked = words('Save your changes or close a tab before opening this section.', 'पहले बदलाव सेव करें या एक टैब बंद करें।', 'ਪਹਿਲਾਂ ਬਦਲਾਅ ਸੇਵ ਕਰੋ ਜਾਂ ਇੱਕ ਟੈਬ ਬੰਦ ਕਰੋ।')
export const lessons: Lesson[] = [
  { path: '', title: intro, tips: [
    tip('[data-guide-search]', 'Use Search records to find a customer, product or document. This tour never saves or submits records.', 'ग्राहक, सामान या दस्तावेज़ खोजने के लिए Search records दबाएँ। गाइड कुछ भी सेव या जमा नहीं करती।', 'ਗਾਹਕ, ਸਮਾਨ ਜਾਂ ਦਸਤਾਵੇਜ਼ ਲੱਭਣ ਲਈ Search records ਦਬਾਓ। ਗਾਈਡ ਕੁਝ ਵੀ ਸੇਵ ਜਾਂ ਜਮ੍ਹਾਂ ਨਹੀਂ ਕਰਦੀ।'),
  ] },
  { path: '/tasks', title: words('Check your work for today','आज का काम देखें','ਅੱਜ ਦਾ ਕੰਮ ਦੇਖੋ'), tips: [
    tip(search, 'Search the open tasks assigned to you. Type a few words from the task.', 'अपने खुले काम ढूँढने के लिए काम के कुछ शब्द लिखें।', 'ਆਪਣੇ ਖੁੱਲ੍ਹੇ ਕੰਮ ਲੱਭਣ ਲਈ ਕੰਮ ਦੇ ਕੁਝ ਸ਼ਬਦ ਲਿਖੋ।'),
    tip(results, 'Check Due and Priority first. Select a task with a linked record to see the original request.', 'पहले Due और Priority देखें। मूल रिकॉर्ड खोलने के लिए उससे जुड़ा काम चुनें।', 'ਪਹਿਲਾਂ Due ਅਤੇ Priority ਦੇਖੋ। ਅਸਲ ਰਿਕਾਰਡ ਖੋਲ੍ਹਣ ਲਈ ਉਸ ਨਾਲ ਜੁੜਿਆ ਕੰਮ ਚੁਣੋ।'),
  ] },
  { path: '/enquiries', title: words('Check before adding an enquiry','नई पूछताछ दर्ज करने से पहले जाँचें','ਨਵੀਂ ਪੁੱਛਗਿੱਛ ਦਰਜ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਜਾਂਚੋ'), tips: [
    tip(search, 'Search by phone, company or product. Compare the request and check who is handling it before replying.', 'फ़ोन, कंपनी या सामान से खोजें। जवाब देने से पहले माँग और ज़िम्मेदार व्यक्ति जाँचें।', 'ਫ਼ੋਨ, ਕੰਪਨੀ ਜਾਂ ਸਮਾਨ ਰਾਹੀਂ ਲੱਭੋ। ਜਵਾਬ ਦੇਣ ਤੋਂ ਪਹਿਲਾਂ ਮੰਗ ਤੇ ਜ਼ਿੰਮੇਵਾਰ ਵਿਅਕਤੀ ਦੇਖੋ।'),
    tip('.workspace .toolbar select', 'Choose On hold to find delayed work or Review due for jobs to check today. All records clears the filter.', 'रुके काम के लिए On hold और आज की जाँच के लिए Review due चुनें। सब देखने के लिए All records चुनें।', 'ਰੁਕੇ ਕੰਮ ਲਈ On hold ਤੇ ਅੱਜ ਦੀ ਜਾਂਚ ਲਈ Review due ਚੁਣੋ। ਸਾਰੇ ਦੇਖਣ ਲਈ All records ਚੁਣੋ।'),
    tip(results, 'Open a row to change Work stage. If work stops, tick On hold and enter a reason and review date. Save labels keeps the current stage.', 'पंक्ति खोलकर Work stage चुनें। काम रुके तो On hold पर टिक करें, कारण और अगली तारीख भरकर Save labels दबाएँ।', 'ਕਤਾਰ ਖੋਲ੍ਹ ਕੇ Work stage ਚੁਣੋ। ਕੰਮ ਰੁਕੇ ਤਾਂ On hold ਚੁਣੋ, ਕਾਰਨ ਤੇ ਅਗਲੀ ਤਾਰੀਖ ਭਰ ਕੇ Save labels ਦਬਾਓ।'),
    tip(create, 'Use New enquiry only for a separate request. Enter contact details, model and quantity. Review any duplicate warning.', 'अलग माँग के लिए ही New enquiry चुनें। संपर्क, मॉडल और मात्रा भरें। डुप्लिकेट की चेतावनी जाँचें।', 'ਵੱਖਰੀ ਮੰਗ ਲਈ ਹੀ New enquiry ਚੁਣੋ। ਸੰਪਰਕ, ਮਾਡਲ ਤੇ ਮਾਤਰਾ ਭਰੋ। ਡੁਪਲੀਕੇਟ ਦੀ ਚੇਤਾਵਨੀ ਦੇਖੋ।'),
  ] },
  { path: '/quotations', title: words('Review a quotation','कोटेशन जाँचें','ਕੋਟੇਸ਼ਨ ਦੀ ਜਾਂਚ ਕਰੋ'), tips: [
    tip(search, 'Find an existing quotation by number or customer before preparing a new one.', 'नई कोटेशन बनाने से पहले नंबर या ग्राहक से पुरानी कोटेशन खोजें।', 'ਨਵੀਂ ਕੋਟੇਸ਼ਨ ਬਣਾਉਣ ਤੋਂ ਪਹਿਲਾਂ ਨੰਬਰ ਜਾਂ ਗਾਹਕ ਨਾਲ ਪੁਰਾਣੀ ਕੋਟੇਸ਼ਨ ਲੱਭੋ।'),
    tip(results, 'Check Valid till, Total including GST and Status. Open a row to review its items. Only drafts can be edited directly.', 'Valid till, GST सहित कुल और Status देखें। सामान जाँचने के लिए पंक्ति खोलें। सिर्फ़ ड्राफ़्ट सीधे बदल सकते हैं।', 'Valid till, GST ਸਮੇਤ ਕੁੱਲ ਤੇ Status ਦੇਖੋ। ਸਮਾਨ ਵੇਖਣ ਲਈ ਕਤਾਰ ਖੋਲ੍ਹੋ। ਸਿਰਫ਼ ਡਰਾਫ਼ਟ ਸਿੱਧਾ ਬਦਲ ਸਕਦੇ ਹੋ।'),
    tip(create, 'Select New quotation or Open to explore the editor. No quotation will be saved.', 'फ़ॉर्म देखने के लिए New quotation या खोलें दबाएँ। कोई कोटेशन सेव नहीं होगी।', 'ਫਾਰਮ ਵੇਖਣ ਲਈ New quotation ਜਾਂ ਖੋਲ੍ਹੋ ਦਬਾਓ। ਕੋਈ ਕੋਟੇਸ਼ਨ ਸੇਵ ਨਹੀਂ ਹੋਵੇਗੀ।','/r/Quotation/new'),
    tip('[aria-label="Find customer"]', 'Search by customer name. Verify the company before selecting its contact and billing address.', 'ग्राहक का नाम खोजें। संपर्क और बिल का पता चुनने से पहले कंपनी जाँचें।', 'ਗਾਹਕ ਦਾ ਨਾਂ ਲੱਭੋ। ਸੰਪਰਕ ਤੇ ਬਿੱਲ ਦਾ ਪਤਾ ਚੁਣਨ ਤੋਂ ਪਹਿਲਾਂ ਕੰਪਨੀ ਦੇਖੋ।'),
    tip('[aria-label="Add product"]', 'Search by item code, name or brand. Check the model, quantity and discount. A blank rate uses the price list.', 'कोड, नाम या ब्रांड से खोजें। मॉडल, मात्रा और छूट जाँचें। रेट खाली हो तो मूल्य सूची लागू होती है।', 'ਕੋਡ, ਨਾਂ ਜਾਂ ਬ੍ਰਾਂਡ ਨਾਲ ਲੱਭੋ। ਮਾਡਲ, ਮਾਤਰਾ ਤੇ ਛੋਟ ਜਾਂਚੋ। ਰੇਟ ਖਾਲੀ ਹੋਵੇ ਤਾਂ ਕੀਮਤ ਸੂਚੀ ਲਾਗੂ ਹੁੰਦੀ ਹੈ।'),
    tip('[data-guide-save]', 'Save draft stores an editable quotation. Check taxes and the final total after saving. Submit only with approval.', 'Save draft से कोटेशन बाद में बदल सकते हैं। सेव करने के बाद टैक्स और कुल जाँचें। अनुमति पर ही Submit करें।', 'Save draft ਨਾਲ ਕੋਟੇਸ਼ਨ ਬਾਅਦ ਵਿੱਚ ਬਦਲ ਸਕਦੇ ਹੋ। ਸੇਵ ਕਰਕੇ ਟੈਕਸ ਤੇ ਕੁੱਲ ਦੇਖੋ। ਮਨਜ਼ੂਰੀ ਨਾਲ ਹੀ Submit ਕਰੋ।'),
  ] },
  { path: '/inventory', title: words('Check stock before promising delivery','डिलीवरी से पहले स्टॉक जाँचें','ਡਿਲੀਵਰੀ ਤੋਂ ਪਹਿਲਾਂ ਸਟਾਕ ਦੇਖੋ'), tips: [
    tip('[data-guide-refresh]', 'Refresh before checking stock. Viewing quantities does not reserve any goods.', 'स्टॉक देखने से पहले Refresh दबाएँ। देखने से माल बुक नहीं होता।', 'ਸਟਾਕ ਦੇਖਣ ਤੋਂ ਪਹਿਲਾਂ Refresh ਦਬਾਓ। ਦੇਖਣ ਨਾਲ ਮਾਲ ਬੁੱਕ ਨਹੀਂ ਹੁੰਦਾ।'),
    tip('[data-guide-card="To receive from suppliers"]', 'Check incoming orders here. Match the supplier and items before receiving goods.', 'यहाँ आने वाले ऑर्डर देखें। माल लेने से पहले सप्लायर और सामान मिलाएँ।', 'ਇੱਥੇ ਆਉਣ ਵਾਲੇ ਆਰਡਰ ਦੇਖੋ। ਮਾਲ ਲੈਣ ਤੋਂ ਪਹਿਲਾਂ ਸਪਲਾਇਰ ਤੇ ਸਮਾਨ ਮਿਲਾਓ।'),
    tip('[data-guide-card="To dispatch to customers"]', 'Ready is a planning estimate. Check the warehouse and serial numbers before dispatch.', 'Ready एक अनुमान है। भेजने से पहले गोदाम और सीरियल नंबर जाँचें।', 'Ready ਇੱਕ ਅੰਦਾਜ਼ਾ ਹੈ। ਭੇਜਣ ਤੋਂ ਪਹਿਲਾਂ ਗੋਦਾਮ ਤੇ ਸੀਰੀਅਲ ਨੰਬਰ ਦੇਖੋ।'),
  ] },
  { path: '/purchase-orders', title: words('Check incoming materials','आया हुआ माल जाँचें','ਆਇਆ ਮਾਲ ਜਾਂਚੋ'), tips: [
    tip(search, 'Search by order number or supplier. Match the order to the delivery note.', 'ऑर्डर नंबर या सप्लायर से खोजें। ऑर्डर को चालान से मिलाएँ।', 'ਆਰਡਰ ਨੰਬਰ ਜਾਂ ਸਪਲਾਇਰ ਨਾਲ ਲੱਭੋ। ਆਰਡਰ ਨੂੰ ਚਲਾਨ ਨਾਲ ਮਿਲਾਓ।'),
    tip(results, 'Check Expected and Received. Open the order to check pending quantities before recording a receipt.', 'Expected और Received देखें। रसीद दर्ज करने से पहले ऑर्डर खोलकर बाकी मात्रा जाँचें।', 'Expected ਤੇ Received ਦੇਖੋ। ਰਸੀਦ ਦਰਜ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਆਰਡਰ ਖੋਲ੍ਹ ਕੇ ਬਾਕੀ ਮਾਤਰਾ ਦੇਖੋ।'),
    tip(create, 'New purchase order starts a draft. Confirm the supplier, items, prices and delivery dates before submitting.', 'New purchase order से ड्राफ़्ट बनाएँ। जमा करने से पहले सप्लायर, सामान, दाम और तारीखें मिलाएँ।', 'New purchase order ਨਾਲ ਡਰਾਫ਼ਟ ਬਣਾਓ। ਜਮ੍ਹਾਂ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਸਪਲਾਇਰ, ਸਮਾਨ, ਰੇਟ ਤੇ ਤਾਰੀਖਾਂ ਮਿਲਾਓ।'),
  ] },
  { path: '/invoices', title: words('Check the balance before following up','भुगतान माँगने से पहले बकाया देखें','ਭੁਗਤਾਨ ਮੰਗਣ ਤੋਂ ਪਹਿਲਾਂ ਬਕਾਇਆ ਦੇਖੋ'), tips: [
    tip(search, 'Search by invoice number or customer. Confirm you have the right bill before calling.', 'बिल नंबर या ग्राहक से खोजें। फ़ोन करने से पहले सही बिल जाँचें।', 'ਬਿੱਲ ਨੰਬਰ ਜਾਂ ਗਾਹਕ ਨਾਲ ਲੱਭੋ। ਫ਼ੋਨ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਸਹੀ ਬਿੱਲ ਦੇਖੋ।'),
    tip(results, 'Due is the payment deadline. Outstanding is the balance after payments. Use this amount for follow-up.', 'Due अंतिम तारीख है। Outstanding भुगतान के बाद बची हुई रकम है। उसी का फ़ॉलो-अप करें।', 'Due ਆਖ਼ਰੀ ਤਾਰੀਖ ਹੈ। Outstanding ਭੁਗਤਾਨ ਤੋਂ ਬਾਅਦ ਬਚੀ ਰਕਮ ਹੈ। ਉਸੇ ਬਾਰੇ ਗੱਲ ਕਰੋ।'),
  ] },
  { path: '', title: words('Replay the guide','गाइड दोबारा देखें','ਗਾਈਡ ਦੁਬਾਰਾ ਦੇਖੋ'), tips: [
    tip('[data-guide-trigger]', 'Select Guide anytime to repeat the tour or change languages.', 'कभी भी Guide दबाकर दोबारा देखें या भाषा बदलें।', 'ਕਦੇ ਵੀ Guide ਦਬਾ ਕੇ ਦੁਬਾਰਾ ਦੇਖੋ ਜਾਂ ਭਾਸ਼ਾ ਬਦਲੋ।'),
  ] },
]

// Optional deep dives keep the first-login tour short. Each sidebar destination has its own lesson.
function list(path: string, en: string, hi: string, pa: string): Lesson {
  return { path, title: words(en, hi, pa), tips: [
    tip(search, en, hi, pa),
    tip(results, 'Select a column with an arrow to change the sort order. Open a row to check its details.', 'क्रम बदलने के लिए तीर वाला कॉलम चुनें। जानकारी देखने के लिए पंक्ति खोलें।', 'ਕ੍ਰਮ ਬਦਲਣ ਲਈ ਤੀਰ ਵਾਲਾ ਕਾਲਮ ਚੁਣੋ। ਵੇਰਵੇ ਲਈ ਕਤਾਰ ਖੋਲ੍ਹੋ।'),
  ] }
}
function section(path: string, selector: string, en: string, hi: string, pa: string): Lesson {
  return { path, title: words('How to use this section', 'यह भाग कैसे इस्तेमाल करें', 'ਇਹ ਭਾਗ ਕਿਵੇਂ ਵਰਤਣਾ ਹੈ'), tips: [tip(selector, en, hi, pa)] }
}
export const moreLessons = [
  section('/', '[aria-label="Reporting period"]', 'Choose a reporting period to compare invoiced sales. Refresh figures after new entries.', 'बिक्री देखने के लिए अवधि चुनें। नई एंट्री के बाद Refresh दबाएँ।', 'ਵਿਕਰੀ ਦੇਖਣ ਲਈ ਮਿਆਦ ਚੁਣੋ। ਨਵੀਂ ਐਂਟਰੀ ਤੋਂ ਬਾਅਦ Refresh ਦਬਾਓ।'),
  list('/notifications','Search your alerts and open a linked message to see its record.','सूचना खोजें और उससे जुड़ा रिकॉर्ड खोलें।','ਸੂਚਨਾ ਲੱਭੋ ਤੇ ਉਸ ਨਾਲ ਜੁੜਿਆ ਰਿਕਾਰਡ ਖੋਲ੍ਹੋ।'),
  list('/customers','Search by name, phone or email before contacting a customer.','ग्राहक से बात करने से पहले नाम, फ़ोन या ईमेल खोजें।','ਗਾਹਕ ਨਾਲ ਗੱਲ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਨਾਂ, ਫ਼ੋਨ ਜਾਂ ਈਮੇਲ ਲੱਭੋ।'),
  list('/opportunities','Search by company, contact or status to check an open deal.','सौदा देखने के लिए कंपनी, संपर्क या स्थिति खोजें।','ਸੌਦਾ ਵੇਖਣ ਲਈ ਕੰਪਨੀ, ਸੰਪਰਕ ਜਾਂ ਸਥਿਤੀ ਲੱਭੋ।'),
  section('/duplicates','.workspace header button','Refresh matches. Compare the requests before treating two records as duplicates.','Refresh दबाएँ। डुप्लिकेट मानने से पहले दोनों माँगें मिलाएँ।','Refresh ਦਬਾਓ। ਡੁਪਲੀਕੇਟ ਮੰਨਣ ਤੋਂ ਪਹਿਲਾਂ ਦੋਵੇਂ ਮੰਗਾਂ ਮਿਲਾਓ।'),
  section('/sales','[aria-label="Whose records"]','Choose Mine for your work or All I can see for all sales records available to you.','अपने काम के लिए Mine और सभी अनुमत रिकॉर्ड के लिए All I can see चुनें।','ਆਪਣੇ ਕੰਮ ਲਈ Mine ਅਤੇ ਸਾਰੇ ਮਨਜ਼ੂਰ ਰਿਕਾਰਡਾਂ ਲਈ All I can see ਚੁਣੋ।'),
  list('/orders','Find an order by number or customer. Compare delivered and billed percentages.','नंबर या ग्राहक खोजें। डिलीवरी और बिल का प्रतिशत मिलाएँ।','ਨੰਬਰ ਜਾਂ ਗਾਹਕ ਲੱਭੋ। ਡਿਲੀਵਰੀ ਤੇ ਬਿੱਲ ਦੀ ਪ੍ਰਤੀਸ਼ਤ ਮਿਲਾਓ।'),
  list('/delivery-notes','Search by delivery note or customer to check dispatch.','डिस्पैच देखने के लिए चालान या ग्राहक खोजें।','ਡਿਸਪੈਚ ਵੇਖਣ ਲਈ ਚਲਾਨ ਜਾਂ ਗਾਹਕ ਲੱਭੋ।'),
  list('/products','Find a product by code or brand and check warehouse balances.','कोड या ब्रांड खोजकर गोदाम का स्टॉक जाँचें।','ਕੋਡ ਜਾਂ ਬ੍ਰਾਂਡ ਲੱਭ ਕੇ ਗੋਦਾਮ ਦਾ ਸਟਾਕ ਦੇਖੋ।'),
  list('/serials','Search the serial number to trace a specific unit.','एक यूनिट का इतिहास देखने के लिए सीरियल नंबर खोजें।','ਇੱਕ ਯੂਨਿਟ ਦਾ ਇਤਿਹਾਸ ਵੇਖਣ ਲਈ ਸੀਰੀਅਲ ਨੰਬਰ ਲੱਭੋ।'),
  list('/stock-moves','Search for an item to review stock received and issued.','आया और गया स्टॉक देखने के लिए सामान खोजें।','ਆਇਆ ਤੇ ਗਿਆ ਸਟਾਕ ਵੇਖਣ ਲਈ ਸਮਾਨ ਲੱਭੋ।'),
  section('/purchasing','.workspace header button:first-of-type','New requirement records what you need. It does not place a supplier order.','New requirement में ज़रूरत दर्ज करें। इससे सप्लायर को ऑर्डर नहीं जाता।','New requirement ਵਿੱਚ ਲੋੜ ਦਰਜ ਕਰੋ। ਇਸ ਨਾਲ ਸਪਲਾਇਰ ਨੂੰ ਆਰਡਰ ਨਹੀਂ ਜਾਂਦਾ।'),
  list('/requirements','Search for an existing requirement before requesting materials.','माल माँगने से पहले पुरानी माँग खोजें।','ਮਾਲ ਮੰਗਣ ਤੋਂ ਪਹਿਲਾਂ ਪੁਰਾਣੀ ਮੰਗ ਲੱਭੋ।'),
  list('/suppliers','Search by supplier name to check earlier purchases.','पिछली खरीद देखने के लिए सप्लायर खोजें।','ਪਿਛਲੀ ਖਰੀਦ ਵੇਖਣ ਲਈ ਸਪਲਾਇਰ ਲੱਭੋ।'),
  list('/receipts','Find a receipt by number or supplier to verify incoming goods.','माल जाँचने के लिए रसीद नंबर या सप्लायर खोजें।','ਮਾਲ ਜਾਂਚਣ ਲਈ ਰਸੀਦ ਨੰਬਰ ਜਾਂ ਸਪਲਾਇਰ ਲੱਭੋ।'),
  section('/finance','[aria-label="Period"]','Choose a period to check invoicing and payments separately.','बिल और भुगतान अलग देखने के लिए अवधि चुनें।','ਬਿੱਲ ਤੇ ਭੁਗਤਾਨ ਵੱਖ ਵੇਖਣ ਲਈ ਮਿਆਦ ਚੁਣੋ।'),
  list('/payments','Search by payment or party. Confirm the amount and direction of payment.','भुगतान या पार्टी खोजें। रकम और लेने या देने की जाँच करें।','ਭੁਗਤਾਨ ਜਾਂ ਪਾਰਟੀ ਲੱਭੋ। ਰਕਮ ਤੇ ਲੈਣ ਜਾਂ ਦੇਣ ਦੀ ਜਾਂਚ ਕਰੋ।'),
  list('/invoices?view=outstanding','Find unpaid invoices for a customer. Check the remaining balance.','ग्राहक के बकाया बिल खोजें और बाकी रकम देखें।','ਗਾਹਕ ਦੇ ਬਕਾਇਆ ਬਿੱਲ ਲੱਭੋ ਤੇ ਬਾਕੀ ਰਕਮ ਦੇਖੋ।'),
  list('/payables','Search supplier invoices before arranging a payment.','भुगतान से पहले सप्लायर के बिल खोजें।','ਭੁਗਤਾਨ ਤੋਂ ਪਹਿਲਾਂ ਸਪਲਾਇਰ ਦੇ ਬਿੱਲ ਲੱਭੋ।'),
  ...['receivables','payables','trial-balance'].map(key => section('/reports/' + key,'.workspace header button','Refresh the report after entries change. Verify the reporting date before using the balances.','एंट्री बदलने पर Refresh करें। शेष रकम पढ़ने से पहले तारीख जाँचें।','ਐਂਟਰੀ ਬਦਲਣ ਉੱਤੇ Refresh ਕਰੋ। ਬਕਾਇਆ ਵੇਖਣ ਤੋਂ ਪਹਿਲਾਂ ਤਾਰੀਖ ਦੇਖੋ।')),
  section('/people','.workspace header button','Use Add person only for a new employee. Verify their working group before granting access.','नए कर्मचारी के लिए Add person चुनें। पहुँच देने से पहले समूह जाँचें।','ਨਵੇਂ ਕਰਮਚਾਰੀ ਲਈ Add person ਚੁਣੋ। ਪਹੁੰਚ ਦੇਣ ਤੋਂ ਪਹਿਲਾਂ ਗਰੁੱਪ ਦੇਖੋ।'),
  section('/settings','.workspace .panel button','Switch between light and dark appearance on this device.','इस डिवाइस पर हल्की या गहरी थीम चुनें।','ਇਸ ਡਿਵਾਈਸ ਉੱਤੇ ਹਲਕੀ ਜਾਂ ਗੂੜ੍ਹੀ ਥੀਮ ਚੁਣੋ।'),
]
