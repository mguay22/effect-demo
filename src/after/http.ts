// Handlers: thin adapters from the API contract to the services.
// If a handler forgets an error, or returns the wrong shape, it doesn't compile.
import { Effect, Layer } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "./api.ts"
import { Checkout } from "./services/Checkout.ts"
import { Inventory } from "./services/Inventory.ts"
import { Orders } from "./services/Orders.ts"

export const ProductsHandlers = HttpApiBuilder.group(
  Api,
  "products",
  Effect.fn(function*(handlers) {
    const inventory = yield* Inventory
    return handlers.handle("list", () => inventory.list)
  }),
)

export const OrdersHandlers = HttpApiBuilder.group(
  Api,
  "orders",
  Effect.fn(function*(handlers) {
    const checkout = yield* Checkout
    const orders = yield* Orders
    return handlers.handleAll({
      create: ({ payload }) => checkout.placeOrder(payload),
      get: ({ params }) => orders.find(params.id),
    })
  }),
)

// All routes, still needing Checkout / Inventory / Orders from the outside.
export const ApiRoutes = HttpApiBuilder.layer(Api, { openapiPath: "/openapi.json" }).pipe(
  Layer.provide([ProductsHandlers, OrdersHandlers]),
)
