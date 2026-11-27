// The business workflow. Compare it with createOrder() in src/before/main.ts.
//
// Read the return type: it lists every way checkout can fail, and the
// dependencies it needs live in the Layer instead of in global imports.
import { Context, Effect, Layer, Schedule } from "effect"
import {
  type CreateOrder,
  type Order,
  OrderId,
  type OutOfStock,
  type PaymentDeclined,
  PaymentTimeout,
  type PaymentUnavailable,
  type ProductNotFound,
} from "../domain.ts"
import { Inventory } from "./Inventory.ts"
import { Orders } from "./Orders.ts"
import { PaymentGateway } from "./PaymentGateway.ts"
import { Shipping } from "./Shipping.ts"

export type CheckoutError =
  | ProductNotFound
  | OutOfStock
  | PaymentDeclined
  | PaymentUnavailable
  | PaymentTimeout

export class Checkout extends Context.Service<Checkout, {
  placeOrder(input: CreateOrder): Effect.Effect<Order, CheckoutError>
}>()("effect-demo/Checkout") {
  static readonly layerNoDeps = Layer.effect(
    Checkout,
    Effect.gen(function*() {
      const inventory = yield* Inventory
      const payments = yield* PaymentGateway
      const shipping = yield* Shipping
      const orders = yield* Orders

      // A retry policy is a value: exponential backoff with jitter, at most 3
      // retries, and only for the transient error. PaymentDeclined fails fast.
      const chargeWithRetry = (amountCents: number, cardToken: string) =>
        payments.charge(amountCents, cardToken).pipe(
          Effect.retry(($) =>
            $(Schedule.exponential("100 millis")).pipe(
              Schedule.jittered,
              Schedule.upTo({ times: 3 }),
              Schedule.while(({ input }) => input._tag === "PaymentUnavailable"),
              Schedule.tap(({ attempt }) => Effect.logWarning(`retrying payment (attempt ${attempt})`)),
            )
          ),
          // A real timeout: the in-flight attempt is *interrupted*, not abandoned.
          Effect.timeoutOrElse({
            duration: "3 seconds",
            orElse: () => Effect.fail(new PaymentTimeout()),
          }),
        )

      const placeOrder = Effect.fn("Checkout.placeOrder")(function*(input: CreateOrder) {
        const product = yield* inventory.find(input.productId)
        const totalCents = product.priceCents * input.quantity

        yield* inventory.reserve(input.productId, input.quantity)

        return yield* Effect.gen(function*() {
          // Charge and quote at the same time. If either fails, the other is
          // interrupted automatically.
          const [charge, quote] = yield* Effect.all(
            [chargeWithRetry(totalCents, input.cardToken), shipping.fastestQuote],
            { concurrency: "unbounded" },
          )

          return yield* orders.create({
            id: OrderId.make(crypto.randomUUID()),
            productId: input.productId,
            quantity: input.quantity,
            totalCents,
            chargeId: charge.chargeId,
            carrier: quote.carrier,
          }).pipe(
            // We took their money but couldn't save the order: give it back.
            Effect.onError(() => payments.refund(charge.chargeId)),
          )
        }).pipe(
          // onError runs on *any* failure: typed errors, defects (a crashed DB
          // insert), and interruption (the client hung up mid-request).
          // A try/catch only sees the first of those three.
          Effect.onError(() => inventory.release(input.productId, input.quantity)),
        )
      })

      return Checkout.of({ placeOrder })
    }),
  )

  // Production wiring: the real (fake) provider + real shipping. Repositories are
  // provided by the caller, so main.ts can choose Postgres and tests can choose memory.
  static readonly layer = this.layerNoDeps.pipe(
    Layer.provide([PaymentGateway.layer, Shipping.layer]),
  )
}
