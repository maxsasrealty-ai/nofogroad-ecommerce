// Store brand, product details, policies and FAQs.
export const brand = {
  name: 'NoFogRoad',
  tagline: 'Designed for the ride.',
  email: 'luxuryaureum@gmail.com'
}
const asset = filename => `${import.meta.env.BASE_URL}images/${filename}`
export const images = [
  { src: asset('img_main/1.jpg'), alt: 'Rider wearing a black balaclava with an orange breath deflector', caption: 'Worn fit' },
  { src: asset('img_main/2.jpg'), alt: 'Rider in winter gear with orange and graphite breath deflectors', caption: 'Winter riding' },
  { src: asset('img_main/3.jpg'), alt: 'Orange breath deflector shown from front and back', caption: 'Orange mask' },
  { src: asset('img_main/4.jpg'), alt: 'Illustrated three-step guide to wearing the breath deflector with a balaclava', caption: 'How to wear' },
  { src: asset('img_main/5.jpg'), alt: 'Graphite breath deflector shown from front and back', caption: 'Graphite mask' },
  { src: asset('img_main/6.jpg'), alt: 'Illustration showing the breath deflector and downward airflow concept', caption: 'Airflow concept' },
  { src: asset('img_main/7.jpeg'), alt: 'Close view of a rider wearing the orange breath deflector with glasses', caption: 'Fit in use' },
  { src: asset('img_main/8.jpg'), alt: 'Illustrated comparison of a clear helmet visor and a fogged visor', caption: 'Helmet comparison' },
]
export const colors = [
  { id: 'orange', label: 'Ember orange', hex: '#db6e38', image: 0 },
  { id: 'black', label: 'Graphite black', hex: '#303534', image: 7 },
]
export const packs = [
  { id: 'single', name: 'Solo mask', description: '1 breath deflector · pick your colour', price: 1049, original: 1499, units: 1 },
  { id: 'winter', name: 'Winter kit', description: '2 deflectors + 1 thermal balaclava', price: 1599, original: 2499, units: 2 },
]
export const productIds = {
  singleOrange: '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0001',
  singleBlack: '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0002',
  winter: '5a7738ba-0ddb-4ef0-9d8b-1e9f4f6b0003',
}
export const currencies = {
  INR: { locale: 'en-IN', rate: 1 },
}
export const money = (amount, currency = 'INR') => {
  const { locale, rate } = currencies[currency] || currencies.INR
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currencies[currency] ? currency : 'INR', maximumFractionDigits: currency === 'INR' ? 0 : 2 }).format(amount * rate)
}
export const benefits = [
  'Flexible silicone construction',
  'Available in orange or graphite',
  'Optional thermal balaclava in the Winter Kit'
]
export const details = [
  {
    q: 'Shipping & delivery',
    a: 'We ship to serviceable PIN codes across India. Orders are typically dispatched within 1–2 business days after successful payment confirmation and delivered within 3–7 business days after dispatch. Tracking details are shared once shipped. Timelines may vary by location and courier availability.',
    policy: { key: 'Shipping & Delivery Policy', label: 'Read our shipping policy' },
  },
  {
    q: 'Return & refund policy',
    a: 'Cancellation, return and replacement requests are handled under our Refund & Cancellation Policy. Contact customer support for assistance.',
    policy: { key: 'Refund & Cancellation Policy', label: 'Read our refund policy' },
  },
  {
    q: 'Product description',
    paragraphs: [
      { label: 'Breath deflector', text: 'Flexible silicone accessory available in orange or graphite.' },
      { label: 'Balaclava (Winter Kit)', text: 'The Winter Kit includes a thermal balaclava with an opening at the chin.' },
      { label: 'Fit and use', text: 'Check the fit with your helmet and ensure breathing, visibility and movement are not restricted.' },
    ],
  },
  {
    q: 'Balaclava benefits',
    benefits: [
      'Warm from head to neck',
      'Soft, stretchy fit',
      'Opening at the chin for your breath',
      'Keeps the mask snug',
    ],
  },
]
export const faqs = [
  { q: 'Who is this designed for?', a: 'Motorcyclists who ride in cold or damp weather and want to explore ways of managing fog caused by exhaled breath.' },
  { q: 'What is included in each pack?', a: 'The solo option includes one deflector in your chosen colour. The winter kit contains one orange and one black deflector plus a balaclava.' },
  { q: 'How should I check the fit?', a: 'Check the fit with your helmet and ensure breathing, visibility and movement are not restricted.' },
  { q: 'Can I use it with prescription glasses?', a: 'Fit may vary by glasses and helmet. Check compatibility and ensure an unobstructed field of view before riding.' },
  { q: 'Does it replace a Pinlock insert?', a: 'No. Follow your helmet manufacturer’s guidance on visor accessories and visibility.' },
  { q: 'How do I clean it?', a: 'Use the cleaning and storage instructions supplied with the actual product. Avoid a cleaning method that damages silicone or fabric.' },
  { q: 'Does it fit every helmet?', a: 'Helmet dimensions vary. Check the fit guide and confirm adequate ventilation, visibility and unrestricted movement before use.' },
]
export const policies = {
  'Privacy Policy': `NoFogRoad collects customer information to process orders, arrange deliveries and provide customer support. Payments are securely processed through Razorpay; we do not store card credentials. Cookies and Meta tracking technologies are used for analytics and marketing, subject to applicable consent. Customer information is not sold to third parties. For privacy questions, contact ${brand.email}.`,
  'Terms of Service': `By using www.nofogroad.in, customers agree to our website policies and purchase terms. Prices are displayed in Indian Rupees (INR). Orders are subject to product availability and successful payment verification. NoFogRoad currently accepts prepaid online payments only. Applicable Indian laws govern all transactions. For assistance, contact ${brand.email}.`,
  'Shipping & Delivery Policy': `NoFogRoad ships to serviceable PIN codes across India. Orders are typically dispatched within 1–2 business days after successful payment confirmation and delivered within 3–7 business days after dispatch. Tracking details are shared once the order is shipped. Delivery timelines may vary depending on location and courier availability. For delivery assistance, contact ${brand.email}.`,
  'Refund & Cancellation Policy': `Orders may be cancelled before dispatch by contacting customer support at ${brand.email}. Return or replacement requests for damaged, defective or incorrectly delivered products may be submitted within 7 days of delivery, without limiting statutory consumer rights. Approved refunds will be credited to the original payment method within 5–7 working days of refund initiation.`,
}
