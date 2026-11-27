// Ask several carriers for a quote and take the fastest answer.
//
// Effect.raceAll interrupts the losers the moment a winner is found. That's
// structured concurrency: no work outlives the thing that asked for it.
import { Context, Effect, Layer } from "effect"

export interface Quote {
  readonly carrier: string
  readonly priceCents: number
}

const carriers = [
  { name: "ups", delayMs: 300, priceCents: 1200 },
  { name: "fedex", delayMs: 150, priceCents: 1500 },
  { name: "dhl", delayMs: 600, priceCents: 900 },
]

export class Shipping extends Context.Service<Shipping, {
  readonly fastestQuote: Effect.Effect<Quote>
}>()("effect-demo/Shipping") {
  static readonly layer = Layer.succeed(
    Shipping,
    Shipping.of({
      fastestQuote: Effect.raceAll(
        carriers.map((carrier) =>
          Effect.sleep(carrier.delayMs).pipe(
            Effect.as<Quote>({ carrier: carrier.name, priceCents: carrier.priceCents }),
            // Runs when this fiber is cancelled. Compare with the "before" logs!
            Effect.onInterrupt(() => Effect.log(`${carrier.name} quote cancelled`)),
          )
        ),
      ).pipe(Effect.withSpan("Shipping.fastestQuote")),
    }),
  )
}
