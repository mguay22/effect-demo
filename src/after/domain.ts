// Domain: schemas are the single source of truth for types, validation,
// JSON encoding, and the OpenAPI docs.
import { Schema } from "effect"

// Branded ids: a ProductId can't be passed where an OrderId is expected.
export const ProductId = Schema.String.pipe(Schema.brand("ProductId"))
export type ProductId = typeof ProductId.Type

export const OrderId = Schema.String.pipe(Schema.brand("OrderId"))
export type OrderId = typeof OrderId.Type

export const Cents = Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0)))

export class Product extends Schema.Class<Product>("Product")({
  id: ProductId,
  name: Schema.String,
  priceCents: Cents,
  stock: Schema.Int,
}) {}

export class Order extends Schema.Class<Order>("Order")({
  id: OrderId,
  productId: ProductId,
  quantity: Schema.Int,
  totalCents: Cents,
  chargeId: Schema.String,
  carrier: Schema.String,
  createdAt: Schema.DateTimeUtcFromString,
}) {}

// The request body. Validation lives here, not in hand-written if statements.
export const CreateOrder = Schema.Struct({
  productId: ProductId,
  quantity: Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 1, maximum: 10 }))),
  cardToken: Schema.NonEmptyString,
})
export type CreateOrder = typeof CreateOrder.Type

// ---------------------------------------------------------------------------
// Errors: each one is a value with a _tag, shows up in the type signature,
// and carries its own HTTP status. No more string matching.
// ---------------------------------------------------------------------------

export class ProductNotFound extends Schema.TaggedError<ProductNotFound>()(
  "ProductNotFound",
  { productId: ProductId },
  { httpApiStatus: 404 },
) {}

export class OrderNotFound extends Schema.TaggedError<OrderNotFound>()(
  "OrderNotFound",
  { orderId: OrderId },
  { httpApiStatus: 404 },
) {}

export class OutOfStock extends Schema.TaggedError<OutOfStock>()(
  "OutOfStock",
  { productId: ProductId, requested: Schema.Int },
  { httpApiStatus: 409 },
) {}

export class PaymentDeclined extends Schema.TaggedError<PaymentDeclined>()(
  "PaymentDeclined",
  { reason: Schema.String },
  { httpApiStatus: 402 },
) {}

// Transient: the provider is flaky. This is the one we retry.
export class PaymentUnavailable extends Schema.TaggedError<PaymentUnavailable>()(
  "PaymentUnavailable",
  {},
  { httpApiStatus: 503 },
) {}

export class PaymentTimeout extends Schema.TaggedError<PaymentTimeout>()(
  "PaymentTimeout",
  {},
  { httpApiStatus: 504 },
) {}
