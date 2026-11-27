// The fake, flaky payment provider, as an Effect service.
//
// The interface says exactly how it can fail: PaymentDeclined | PaymentUnavailable.
// Callers can't forget about those, because the compiler won't let them.
import { Config, Context, Effect, Layer, Random } from "effect"
import { PaymentDeclined, PaymentUnavailable } from "../domain.ts"

export class PaymentGateway extends Context.Service<PaymentGateway, {
  charge(amountCents: number, cardToken: string): Effect.Effect<{ readonly chargeId: string }, PaymentDeclined | PaymentUnavailable>
  refund(chargeId: string): Effect.Effect<void>
}>()("effect-demo/PaymentGateway") {
  // The "real" (fake) provider. Its chaos settings come from Config, which is
  // read from env vars by default and is just another dependency.
  static readonly layer = Layer.effect(
    PaymentGateway,
    Effect.gen(function*() {
      const failureRate = yield* Config.Number("PAYMENT_FAILURE_RATE").pipe(Config.withDefault(0.5))
      const latencyMs = yield* Config.Int("PAYMENT_LATENCY_MS").pipe(Config.withDefault(200))

      const charge = Effect.fn("PaymentGateway.charge")(function*(amountCents: number, cardToken: string) {
        yield* Effect.annotateCurrentSpan({ amountCents })
        yield* Effect.sleep(latencyMs)

        if (cardToken === "tok_declined") {
          return yield* new PaymentDeclined({ reason: "insufficient_funds" })
        }
        // Effect's Random is a service too, so tests can make it deterministic.
        if ((yield* Random.next) < failureRate) {
          yield* Effect.logWarning("payment provider unavailable")
          return yield* new PaymentUnavailable()
        }
        return { chargeId: `ch_${crypto.randomUUID().slice(0, 8)}` }
      })

      const refund = Effect.fn("PaymentGateway.refund")(function*(chargeId: string) {
        yield* Effect.sleep(latencyMs)
        yield* Effect.logInfo(`refunded ${chargeId}`)
      })

      return PaymentGateway.of({ charge, refund })
    }),
  )
}
