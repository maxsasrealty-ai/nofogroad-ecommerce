// Store brand, product details, policies and FAQs.
export const brand = {
  name: 'NoFogRoad',
  tagline: 'Designed for the ride.',
  email: 'luxuryaureum@gmail.com'
}
export const currencies = {
  INR: { locale: 'en-IN', rate: 1 },
}
export const money = (amount, currency = 'INR') => {
  const { locale, rate } = currencies[currency] || currencies.INR
  return new Intl.NumberFormat(locale, { style: 'currency', currency: currencies[currency] ? currency : 'INR', maximumFractionDigits: currency === 'INR' ? 0 : 2 }).format(amount * rate)
}
