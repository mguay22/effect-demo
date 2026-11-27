// Ask several carriers for a quote and take the fastest answer.

const carriers = [
  { name: "ups", delayMs: 300, priceCents: 1200 },
  { name: "fedex", delayMs: 150, priceCents: 1500 },
  { name: "dhl", delayMs: 600, priceCents: 900 },
]

async function quote(carrier: (typeof carriers)[number]) {
  await new Promise((r) => setTimeout(r, carrier.delayMs))
  // 🐛 Promise.race doesn't cancel the losers: all three lines print on every
  // request, long after the response has been sent.
  console.log(`[shipping] ${carrier.name} finished quoting`)
  return { carrier: carrier.name, priceCents: carrier.priceCents }
}

export function fastestQuote() {
  return Promise.race(carriers.map(quote))
}
