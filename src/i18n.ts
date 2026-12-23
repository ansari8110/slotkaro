import { useState } from 'react'

const en = {
  step: ['Service', 'Person', 'Time', 'Details'],
  chooseService: 'What would you like to book?',
  choosePerson: 'Who would you like?',
  chooseTime: 'Pick a day and time',
  yourDetails: 'Your details',
  anyone: 'Anyone who is free',
  anyoneHint: 'Shows the most times',
  parts: ['Morning', 'Afternoon', 'Evening'],
  earlier: 'Earlier dates', later: 'Later dates',
  noDay: 'No free times on this day. Days with a dot have some.',
  noWeeks: 'No free times in these two weeks. Try later dates.',
  noServices: 'Online booking is not open yet. Please call us.',
  name: 'Name', phone: 'Mobile number', email: 'Email (optional)', note: 'Anything we should know? (optional)',
  phoneHint: 'So we can reach you about this visit',
  confirm: 'Confirm booking', saving: 'Saving…', back: 'Back', with: 'with', free: 'Free',
  booked: 'You are booked', cancelled: 'This booking is cancelled', done: 'Visit complete', missed: 'Marked as missed',
  yourBooking: 'Your booking', code: 'Booking code', keep: 'Keep this page’s link. You can move or cancel your booking here.',
  addCal: 'Add to phone calendar', google: 'Google Calendar', message: 'Message us', map: 'Directions', call: 'Call',
  move: 'Change time', cancel: 'Cancel booking', cancelAsk: 'Cancel this booking? The time will open up for others.',
  yesCancel: 'Yes, cancel it', keepIt: 'Keep it', moved: 'Your booking has a new time', saveTime: 'Save new time',
  tooLate: 'It is too late to change this online. Please call us.', again: 'Book again',
  demo: 'This is a sample business. Nothing you book here is real.', closed: 'Closed', hours: 'Opening hours', other: 'हिन्दी',
}
const hi: typeof en = {
  step: ['सेवा', 'किससे', 'समय', 'जानकारी'],
  chooseService: 'आप क्या बुक करना चाहते हैं?',
  choosePerson: 'किससे मिलना चाहेंगे?',
  chooseTime: 'दिन और समय चुनें',
  yourDetails: 'आपकी जानकारी',
  anyone: 'जो भी खाली हो',
  anyoneHint: 'सबसे ज़्यादा समय दिखेंगे',
  parts: ['सुबह', 'दोपहर', 'शाम'],
  earlier: 'पहले की तारीखें', later: 'आगे की तारीखें',
  noDay: 'इस दिन कोई समय खाली नहीं है। बिंदी वाले दिनों में समय है।',
  noWeeks: 'इन दो हफ़्तों में कोई समय खाली नहीं है। आगे की तारीखें देखें।',
  noServices: 'ऑनलाइन बुकिंग अभी शुरू नहीं हुई है। कृपया कॉल करें।',
  name: 'नाम', phone: 'मोबाइल नंबर', email: 'ईमेल (ज़रूरी नहीं)', note: 'कुछ बताना चाहेंगे? (ज़रूरी नहीं)',
  phoneHint: 'ताकि हम इस बुकिंग के बारे में बता सकें',
  confirm: 'बुकिंग पक्की करें', saving: 'सेव हो रहा है…', back: 'पीछे', with: '·', free: 'मुफ़्त',
  booked: 'आपकी बुकिंग हो गई', cancelled: 'यह बुकिंग रद्द हो चुकी है', done: 'विज़िट पूरी हुई', missed: 'आप नहीं आ पाए',
  yourBooking: 'आपकी बुकिंग', code: 'बुकिंग कोड', keep: 'इस पेज का लिंक संभालकर रखें। यहीं से समय बदल या बुकिंग रद्द कर सकते हैं।',
  addCal: 'फ़ोन कैलेंडर में जोड़ें', google: 'Google Calendar', message: 'मैसेज करें', map: 'रास्ता देखें', call: 'कॉल करें',
  move: 'समय बदलें', cancel: 'बुकिंग रद्द करें', cancelAsk: 'क्या यह बुकिंग रद्द करनी है? यह समय किसी और को मिल सकता है।',
  yesCancel: 'हाँ, रद्द करें', keepIt: 'रहने दें', moved: 'आपकी बुकिंग का समय बदल गया', saveTime: 'नया समय सेव करें',
  tooLate: 'अब ऑनलाइन बदलाव नहीं हो सकता। कृपया कॉल करें।', again: 'फिर से बुक करें',
  demo: 'यह एक नमूना है। यहाँ की गई बुकिंग असली नहीं है।', closed: 'बंद', hours: 'खुलने का समय', other: 'English',
}

export function useLanguage() {
  const [lang, setLang] = useState<'en' | 'hi'>(() => (localStorage.getItem('sk-lang') === 'hi' ? 'hi' : 'en'))
  return {
    t: lang === 'hi' ? hi : en,
    lang,
    locale: lang === 'hi' ? 'hi-IN' : 'en-IN',
    toggle: () => {
      const next = lang === 'hi' ? 'en' : 'hi'
      localStorage.setItem('sk-lang', next)
      setLang(next)
    },
  }
}
export type Words = typeof en
