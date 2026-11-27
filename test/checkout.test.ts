// Testing without mocks: every dependency is a Layer, so tests just provide
// different Layers. No jest.mock, no module patching, no database.
import { describe, expect, test } from "bun:test"
import { Effect, Layer, Ref } from "effect"
import { HttpServer } from "effect/http"
import { HttpApiTest } from "effect/http-api"
import { Api } from "../src/after/api.ts"
import { PaymentDeclined, PaymentUnavailable, Product, ProductId } from "../src/after/domain.ts"
import { OrdersHandlers, ProductsHandlers } from "../src/after/http.ts"
import { Checkout } from "../src/after/services/Checkout.ts"
import { Inventory } from "../src/after/services/Inventory.ts"
import { Orders } from "../src/after/services/Orders.ts"
import { PaymentGateway } from "../src/after/services/PaymentGateway.ts"
import { Shipping } from "../src/after/services/Shipping.ts"

const keyboard = new Product({ id: ProductId.make("keyboard"), name: "Keyboard", priceCents: 14900, stock: 5 })

type Outcome = "ok" | "unavailable" | "declined"

// A scripted payment provider: returns the given outcomes in order (the last
// one repeats) and counts how many times it was called.
const scriptedPayments = (calls: Ref.Ref<number>, outcomes: ReadonlyArray<Outcome>) =>
  Layer.succeed(
    PaymentGateway,
    PaymentGateway.of({
      charge: () =>
        Effect.gen(function*() {
          const n = yield* Ref.getAndUpdate(calls, (c) => c + 1)
          const outcome = outcomes[Math.min(n, outcomes.length - 1)]
          if (outcome === "unavailable") return yield* new PaymentUnavailable()
          if (outcome === "declined") return yield* new PaymentDeclined({ reason: "test" })
          return { chargeId: `ch_test_${n}` }
        }),
      refund: () => Effect.void,
    }),
  )

// The real Checkout logic, on in-memory repositories and a given payment provider.
// Compare with main.ts: same Checkout, different Layers underneath.
const testServices = (payments: Layer.Layer<PaymentGateway>) =>
  Checkout.layerNoDeps.pipe(
    Layer.provideMerge(Layer.mergeAll(Inventory.layerMemory([keyboard]), Orders.layerMemory, payments, Shipping.layer)),
  )

const run = <A, E>(
  outcomes: ReadonlyArray<Outcome>,
  program: (calls: Ref.Ref<number>) => Effect.Effect<A, E, Checkout | Inventory | Orders>,
) =>
  Effect.gen(function*() {
    const calls = yield* Ref.make(0)
    return yield* program(calls).pipe(Effect.provide(testServices(scriptedPayments(calls, outcomes))))
  }).pipe(Effect.runPromise)

const order = { productId: keyboard.id, quantity: 2, cardToken: "tok_visa" }

describe("Checkout", () => {
  test("places an order and reserves stock", () =>
    run(["ok"], () =>
      Effect.gen(function*() {
        const placed = yield* (yield* Checkout).placeOrder(order)
        expect(placed.totalCents).toBe(29800)
        expect(placed.carrier).toBe("fedex") // fastest carrier wins the race

        const product = yield* (yield* Inventory).find(keyboard.id)
        expect(product.stock).toBe(3)
      })))

  test("retries a flaky provider until it succeeds", () =>
    run(["unavailable", "unavailable", "ok"], (calls) =>
      Effect.gen(function*() {
        yield* (yield* Checkout).placeOrder(order)
        expect(yield* Ref.get(calls)).toBe(3)
      })))

  test("does not retry a declined card, and releases the stock", () =>
    run(["declined"], (calls) =>
      Effect.gen(function*() {
        const error = yield* Effect.flip((yield* Checkout).placeOrder(order))
        expect(error).toBeInstanceOf(PaymentDeclined)
        expect(yield* Ref.get(calls)).toBe(1)

        const product = yield* (yield* Inventory).find(keyboard.id)
        expect(product.stock).toBe(5)
      })))

  test("gives up after 3 retries and releases the stock", () =>
    run(["unavailable"], (calls) =>
      Effect.gen(function*() {
        // Effect.flip swaps success and error, handy for asserting on failures.
        const error = yield* Effect.flip((yield* Checkout).placeOrder(order))
        expect(error._tag).toBe("PaymentUnavailable")
        expect(yield* Ref.get(calls)).toBe(4)

        const product = yield* (yield* Inventory).find(keyboard.id)
        expect(product.stock).toBe(5)
      })))

  test("fails with OutOfStock without charging", () =>
    run(["ok"], (calls) =>
      Effect.gen(function*() {
        const error = yield* Effect.flip((yield* Checkout).placeOrder({ ...order, quantity: 6 }))
        expect(error._tag).toBe("OutOfStock")
        expect(yield* Ref.get(calls)).toBe(0)
      })))
})

describe("HTTP API", () => {
  // The same routes main.ts serves, exercised through a generated typed client
  // without opening a port.
  test("typed client round-trip, including typed errors", () =>
    Effect.gen(function*() {
      const client = yield* HttpApiTest.groups(Api, ["products", "orders"])

      const products = yield* client.products.list()
      expect(products.map((p) => p.id)).toEqual([keyboard.id])

      const created = yield* client.orders.create({ payload: order })
      const fetched = yield* client.orders.get({ params: { id: created.id } })
      expect(fetched.id).toBe(created.id)

      const error = yield* Effect.flip(client.orders.create({ payload: { ...order, productId: ProductId.make("nope") } }))
      expect(error._tag).toBe("ProductNotFound")
    }).pipe(
      Effect.scoped,
      Effect.provide(
        Layer.mergeAll(
          Layer.mergeAll(ProductsHandlers, OrdersHandlers).pipe(
            Layer.provide(
              testServices(Layer.unwrap(Effect.map(Ref.make(0), (calls) => scriptedPayments(calls, ["ok"])))),
            ),
          ),
          HttpServer.layerServices,
        ),
      ),
      Effect.runPromise,
    ))
})
