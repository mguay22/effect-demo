// A fake, flaky payment provider. Same behaviour as the Effect version's
// PaymentGateway, so the comparison is fair.

const FAILURE_RATE = Number(process.env.PAYMENT_FAILURE_RATE ?? 0.5)
const LATENCY_MS = Number(process.env.PAYMENT_LATENCY_MS ?? 200)

export async function charge(amountCents: number, cardToken: string): Promise<{ chargeId: string }> {
  await new Promise((r) => setTimeout(r, LATENCY_MS))

  if (cardToken === "tok_declined") {
    // Which "kind" of error is this? The caller has to remember to check a string.
    throw new Error("card_declined")
  }
  if (Math.random() < FAILURE_RATE) {
    throw new Error("provider_unavailable")
  }
  return { chargeId: `ch_${crypto.randomUUID().slice(0, 8)}` }
}

export async function refund(chargeId: string): Promise<void> {
  await new Promise((r) => setTimeout(r, LATENCY_MS))
  console.log(`[payments] refunded ${chargeId}`)
}
