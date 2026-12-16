// EDIT THIS FILE to update your brand, price, currencies, product details, photos and FAQs.
// All figures, policy copy and imagery are demonstration placeholders, not verified claims.
export const brand = {
  name: 'NoFogRoad',
  tagline: 'Designed for the ride.',
  email: 'support@example.com'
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
  'Designed to direct exhaled air downwards',
  'Flexible silicone contact surface',
  'Helmet-friendly low-profile concept',
  'Optional thermal head and neck coverage'
]
export const details = [
  {
    q: 'Shipping & delivery',
    a: 'Our anti-fog masks went viral, and we are working through a high volume of orders. Thank you for your patience: please allow 3–5 business days for your order to be prepared and shipped. Free tracked shipping on every order, and you will get your tracking number by email as soon as it ships.',
    timeline: [
      { label: 'Order preparation', value: '3–5 days*' },
      { label: 'Shipping', value: '5–8 days*' },
      { label: 'At your door in', value: '8–13 days*' },
    ],
    note: '*Business days. Delivery times are estimates and cannot be guaranteed.',
    policy: { key: 'Shipping policy', label: 'Read our shipping policy' },
  },
  {
    q: 'Return & refund policy',
    a: 'Every order has our 60-day guarantee. If it arrives damaged, gets lost or does not work as promised, contact us and we make it right.',
    policy: { key: 'Refund policy', label: 'Read our refund policy' },
  },
  {
    q: 'Product description',
    paragraphs: [
      { label: 'Anti-fog mask', text: 'Soft, flexible silicone in orange or black. Your breath goes down, your visor stays clear.' },
      { label: 'Balaclava (Winter Pack)', text: 'Warm thermal fabric in black. It covers your head and neck under the helmet, with an opening at the chin so your breath can get out.' },
      { label: 'How to wear it', text: 'Put the mask on first, then pull the balaclava over it. The vent comes out through the opening at the chin.' },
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
  { q: 'How is it intended to work?', a: 'The concept routes exhaled air towards the chin instead of towards a helmet visor. Results depend on the final product, fit and weather conditions.' },
  { q: 'Can I use it with prescription glasses?', a: 'The concept is designed around that use case. Verify compatibility with your individual glasses, helmet and fit before riding.' },
  { q: 'Does it replace a Pinlock insert?', a: 'No replacement claim is made. Follow your helmet manufacturer’s guidance on anti-fog accessories and visibility.' },
  { q: 'How do I clean it?', a: 'Use the cleaning and storage instructions supplied with the actual product. Avoid a cleaning method that damages silicone or fabric.' },
  { q: 'Does it fit every helmet?', a: 'Helmet dimensions vary. Check the fit guide and confirm adequate ventilation, visibility and unrestricted movement before use.' },
]
export const feedback = [
  { name: 'Rohan Kulkarni', location: 'Pune', rating: 5, text: 'Mera chashma bike chalate time bahut fog hota tha. 4-5 din se use kar raha hu, ab pehle se kaafi better hai.' },
  { name: 'Arjun Malhotra', location: 'Gurugram', rating: 5, text: 'Really useful for early morning rides. Fits nicely inside my helmet and feels comfortable even on longer rides.' },
  { name: 'Vikramjeet Singh', location: 'Chandigarh', rating: 4, text: 'Product sahi hai bhai, bas starting me fitting adjust karne me thoda time laga.' },
  { name: 'Siddharth Nair', location: 'Bengaluru', rating: 5, text: 'Been using it for a week now. Pretty comfortable and easy to clean. Glad I went with the orange one.' },
  { name: 'Nikhil Sharma', location: 'Dehradun', rating: 5, text: 'सुबह बाइक से ऑफिस जाता हूं। ठंड में काफी फायदा हुआ है। क्वालिटी भी अच्छी लगी।' },
  { name: 'Karthik Reddy', location: 'Hyderabad', rating: 4, text: 'Good product overall. Took me a couple of rides to get the fit right, but no complaints so far.' },
  { name: 'Rahul Yadav', location: 'Noida', rating: 5, text: 'Bhai chashma lagane walo ke liye mast cheez hai 👍' },
  { name: 'Amit Chauhan', location: 'Ghaziabad', rating: 5, text: 'कल सुबह पहली बार इस्तेमाल किया। उम्मीद से अच्छा लगा।' },
  { name: 'Aditya Verma', location: 'Delhi', rating: 5, text: 'Simple product, does the job. Definitely better than my regular face cover.' },
  { name: 'Manpreet Singh', location: 'Ludhiana', rating: 4, text: 'Thand me daily riding ke liye badhiya hai. Black colour jyada accha laga mujhe.' },
  { name: 'Abhishek Mishra', location: 'Lucknow', rating: 5, text: 'Received it yesterday. Material feels good and the fitting is better than expected.' },
  { name: 'Deepak Kumar', location: 'Meerut', rating: 5, text: 'बढ़िया प्रोडक्ट है। मेरे हेलमेट में आराम से फिट हो गया।' },
]
export const policies = {
  'Privacy policy': 'Add your actual privacy policy, including the customer and order data collected by checkout, its storage and processing in Supabase, retention, contact details and applicable legal requirements.',
  'Terms of service': 'Add your actual business details, purchasing terms and applicable conditions before launch.',
  'Shipping policy': 'Please allow 3–5 business days for order preparation and shipping. Tracked shipping is free. Shipping is estimated at 5–8 business days, with delivery in approximately 8–13 business days total. Delivery estimates are not guaranteed.',
  'Refund policy': 'Every order has a 60-day guarantee. If an order arrives damaged, gets lost, or does not work as promised, contact support and we will make it right.',
}
