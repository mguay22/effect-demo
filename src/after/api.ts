// The API contract. Pure schemas, no server code, so the same definition
// powers the server, a fully typed client, and the OpenAPI docs at /docs.
import { Schema } from "effect"
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import {
  CreateOrder,
  Order,
  OrderId,
  OrderNotFound,
  OutOfStock,
  PaymentDeclined,
  PaymentTimeout,
  PaymentUnavailable,
  Product,
  ProductNotFound,
} from "./domain.ts"

export class ProductsApi extends HttpApiGroup.make("products")
  .add(HttpApiEndpoint.get("list", "/products", { success: Schema.Array(Product) }))
{}

export class OrdersApi extends HttpApiGroup.make("orders")
  .add(
    HttpApiEndpoint.post("create", "/orders", {
      payload: CreateOrder,
      success: Order.pipe(HttpApiSchema.status(201)),
      // Every error the endpoint can return, with its status code. Ends up in
      // the OpenAPI spec and in the typed client.
      error: [ProductNotFound, OutOfStock, PaymentDeclined, PaymentUnavailable, PaymentTimeout],
    }),
    HttpApiEndpoint.get("get", "/orders/:id", {
      params: { id: OrderId },
      success: Order,
      error: OrderNotFound,
    }),
  )
{}

export class Api extends HttpApi.make("checkout-api")
  .add(ProductsApi)
  .add(OrdersApi)
  .annotateMerge(OpenApi.annotations({ title: "Checkout API (Effect)" }))
{}
