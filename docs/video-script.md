# Video script: "Your checkout endpoint charged a customer who saw an error page"
### Effect 4 in 2026: from async/await to Effect, on the same API

**Runtime:** ~26 min · **Built from:** `docs/video-outline.md`

How to read this:
- **▶ SCREEN** is what's on camera. **$** is a command to run live.
- Plain paragraphs are the voiceover. Say it loosely; it's written to be spoken, not read word for word.
- *(Italics in parentheses)* are delivery notes.
- Every terminal output quoted below was captured from this repo on 2026-11-27. If yours differs, trust yours.

---

## Pre-roll checklist

```sh
bun install && bun db:up && bun reset
bun test && bun typecheck          # 6 pass, clean typecheck
```

- **Four terminal panes:** `before` server, `after` server, a client pane, a spare.
- **Editor:** font size up, Effect language service enabled (hovers matter in section 4).
- **Hangup demo env:** both servers need `PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0`.
  Everything else runs on the default chaos (50% failure, 200ms latency).
- **Two "break it" edits** (sections 3 and 4). Rehearse them and undo with ⌘Z on camera.
- Run `bun reset` before every demo. The DB is shared by both servers.

---

## COLD OPEN (0:00 – 0:45)

**▶ SCREEN:** Terminal, full screen. Both servers already running with the slow-provider env.

This is a checkout endpoint. It's normal TypeScript: async/await, try/catch, Postgres. It would pass code review. I'd have approved it.

Watch what happens when a customer's phone loses signal halfway through paying.

**$** `bun reset && bun demo before hangup`

```
start: keyboard stock=25, orders=0
client gave up after 500ms (the customer sees an error page)
end  : keyboard stock=22, orders=1
```

The customer saw an error page. And then, three keyboards left the warehouse, an order got written, and their card got charged. They're going to hit "Buy" again.

*(Beat.)*

Same API, same database, same fake payment provider, rewritten with Effect:

**$** `bun reset && bun demo after hangup`

```
start: keyboard stock=25, orders=0
client gave up after 500ms (the customer sees an error page)
end  : keyboard stock=25, orders=0
```

Nothing charged, nothing reserved, nothing written. By the end of this video you'll know exactly why. Not just the hangup: typed errors, retries, timeouts that actually cancel things, dependency injection without decorators, and tests without a single mock. It's all in one small repo, linked below.

**▶ SCREEN:** Title card. *Effect 4: from async/await to Effect.*

---

## INTRO: WHAT EFFECT IS, AND WHY WE'RE USING IT (0:45 – 2:45)

**▶ SCREEN:** Face cam. Cut to the effect.website homepage as b-roll for the first line.

Before we touch any code, a quick word on what Effect actually is, because the name doesn't tell you much.

Effect is an open-source TypeScript library. The simplest way I can put it: it's the standard library TypeScript never shipped with, aimed at the boring, hard parts of production code. Errors, retries, timeouts, concurrency, cancellation, dependency injection, config, logging, tracing. Every real backend ends up needing all of these. Normally you get them from a dozen different packages, or you hand-roll them, and none of them know about each other.

**▶ SCREEN:** Simple slide: a dozen small logos/labels (retry lib, DI container, validation lib, logger, AbortController, ...) collapsing into one box labelled `Effect`.

Effect gives you one model for all of them. The retry knows about the timeout. The timeout knows how to cancel. Cancellation knows how to run your cleanup. And the type system tracks all of it.

The core idea fits in one sentence: **an Effect is a description of a program, not a program that's already running.** A Promise starts the moment you create it, and from then on you can only wait for it. An Effect is a value, like a recipe. Because nothing has run yet, the runtime can add retries, time it out, race it, cancel it, or swap out what it depends on, before and while it runs.

**▶ SCREEN:** Face cam.

So why use it for this video, on a checkout endpoint? Because checkout is exactly where plain async/await gets quietly dangerous. You're touching money and inventory, talking to a flaky third party, doing things in parallel, and the client can vanish at any moment. Most of the bugs there aren't in the happy path. They're in the "what if this fails halfway" paths, and those are the paths TypeScript's types don't see at all.

I also want to be honest about the cost up front. Effect is a real thing to learn. It has its own vocabulary, it touches every function it runs through, and the first week feels slower. I'm not going to tell you to rewrite your whole codebase. What I'll do is show you the same API twice, plain and Effect, with the same database and the same fake payment provider, so you can judge the trade yourself.

And one note on versions: this is **Effect 4**. If you looked at Effect a while ago and bounced off, a lot has been simplified. HTTP, SQL and the platform pieces now ship inside the main `effect` package instead of a pile of separate ones.

Let's start with the code most of us would actually write.

---

## 1. THE "BEFORE" CODE (2:45 – 5:00)

**▶ SCREEN:** `src/before/main.ts`, top of file.

Here's the plain version. I want to be fair to it: nothing in here is outrageous. This is the code most of us write every day, and that's the point.

**▶ SCREEN:** Highlight line 11, `const sql = postgres(...)`.

First, a global database client. Every function reaches out and grabs it. Remember that, it comes back when we try to test this.

**▶ SCREEN:** `chargeWithRetry`, lines 16–29.

Payments are flaky, so we retry. A `while (true)`, a try/catch, and look at line 21: `err: any`. We have no idea what we caught. So line 23 decides whether to retry by comparing a *string*. `"provider_unavailable"`. If someone in the payments module renames that message, this still compiles and we silently stop retrying.

**▶ SCREEN:** `withTimeout`, lines 32–37.

Then a timeout, written the way everyone writes it: race the promise against a `setTimeout`. Two problems. The timer is never cleared. And when the timeout wins, the charge... keeps going. `Promise.race` doesn't cancel anything, it just stops listening. So a timed-out payment can still succeed after we've told the customer it failed.

**▶ SCREEN:** `createOrder`, lines 39–76. Scroll slowly.

The main workflow. Hand-written validation with `if`s, and even after those checks `body` is still `any`. Look up the product, reserve stock with a conditional `UPDATE` so two buyers can't grab the last unit. Good. Then charge the card and get a shipping quote in parallel with `Promise.all`, and if that throws, the `catch` on line 63 puts the stock back.

That `catch` is the whole story of the cold open. Hold onto it.

**▶ SCREEN:** `toResponse`, lines 79–92.

At the end, errors become HTTP statuses by... looking up `err.message` in an object. A typo here compiles fine and turns a 409 into a 500.

**▶ SCREEN:** `src/before/shipping.ts`.

Shipping asks three carriers for a quote and takes the fastest, with `Promise.race`. Let's place one order and watch the logs.

**$** `bun reset && curl -s -XPOST localhost:3461/orders -H 'content-type: application/json' -d '{"productId":"keyboard","quantity":1,"cardToken":"tok_visa"}'`

**▶ SCREEN:** The before server's pane.

```
[shipping] fedex finished quoting
[shipping] ups finished quoting
[shipping] dhl finished quoting
```

FedEx won. We already sent the response. UPS and DHL kept working anyway. In this demo it's a `setTimeout`. In production it's three HTTP calls, three sockets, and three bills from the carriers' APIs.

**▶ SCREEN:** Back to the `catch` at line 63.

Now the cold open makes sense. When the client hangs up, `Bun.serve` doesn't cancel our handler, and it isn't an error, so nothing is *thrown*. The `catch` never runs. The function just carries on to completion with nobody listening: charge, insert, done.

Three questions to keep in mind:
1. How would you know, from a function's type, how it can fail?
2. How do you *cancel* work you no longer need?
3. How would you test `createOrder` without a real database?

---

## 2. WHAT IS AN EFFECT? (5:00 – 7:00)

**▶ SCREEN:** Blank editor, or a slide with one line:

```ts
Effect<Success, Error, Requirements>
```

Remember the one-sentence version from the intro: an Effect is a *description* of a program, a value you can retry, time out, or race before anything runs. Here's what that value's type looks like.

It carries three things. What it succeeds with. How it can fail. And what it needs from the outside world to run.

**▶ SCREEN:** `src/after/services/Checkout.ts`, lines 21–30.

```ts
export type CheckoutError =
  | ProductNotFound
  | OutOfStock
  | PaymentDeclined
  | PaymentUnavailable
  | PaymentTimeout

placeOrder(input: CreateOrder): Effect.Effect<Order, CheckoutError>
```

Here's our checkout in the Effect version. Read the signature: it returns an `Order`, or fails with one of exactly these five errors. That's question one answered, in the type, before we've read a line of the implementation.

**▶ SCREEN:** Scroll to `placeOrder`, line 58.

And the code doesn't look alien. `Effect.gen` with `function*`, and `yield*` where you'd write `await`. Same shape as async/await, top to bottom. You get more information out of it, and you don't have to learn to read it all over again.

---

## 3. TYPED ERRORS (7:00 – 10:00)

**▶ SCREEN:** `src/after/domain.ts`, lines 39–79.

Errors in Effect are values. Here's one:

```ts
export class PaymentDeclined extends Schema.TaggedError<PaymentDeclined>()(
  "PaymentDeclined",
  { reason: Schema.String },
  { httpApiStatus: 402 },
) {}
```

It has a `_tag`, so we can tell errors apart without string matching. It has typed fields: `reason`. And it carries its own HTTP status. Remember `toResponse` from the before code, the big string-to-number table? That table just doesn't exist anymore. The error *is* the mapping.

**▶ SCREEN:** Point at `PaymentUnavailable`, line 68–73.

And `PaymentUnavailable` is the transient one, the one we'll retry. That distinction used to live in a string compare on line 23. Now it's a type.

**▶ SCREEN:** Back to `Checkout.ts`, the `CheckoutError` union.

Let's prove the compiler is actually watching. I'll delete `PaymentDeclined` from the list of errors checkout is allowed to fail with.

**▶ SCREEN:** Delete the `| PaymentDeclined` line. Save. Red squiggle appears on `Checkout.of({ placeOrder })`, near line 91. Hover it.

```
Type 'PaymentDeclined' is not assignable to type 'CheckoutError'
```

The implementation can still fail with a declined card, because the payment gateway says it can, and I just claimed it couldn't. The compiler won't let me lie about it. Compare that with the before code, where you'd find out from a customer.

**▶ SCREEN:** ⌘Z. Squiggle gone.

**$** `bun demo after declined`

```
402 {
  _tag: "PaymentDeclined",
  reason: "insufficient_funds",
}
```

A 402 with a structured body. And in the server logs:

**▶ SCREEN:** After server pane.

```
released 1x keyboard
Sent HTTP response { "http.status": 402 }
```

Stock released, and there's no retry log, because a declined card should fail fast. We'll see where that rule lives in a minute.

---

## 4. SERVICES & LAYERS (10:00 – 13:00)

**▶ SCREEN:** `src/after/services/PaymentGateway.ts`, lines 8–11.

Question three: testing without a database. In the before code, everything imported a global. Here, every dependency is a *service*.

```ts
export class PaymentGateway extends Context.Service<PaymentGateway, {
  charge(amountCents: number, cardToken: string):
    Effect.Effect<{ readonly chargeId: string }, PaymentDeclined | PaymentUnavailable>
  refund(chargeId: string): Effect.Effect<void>
}>()("effect-demo/PaymentGateway") {
```

A `Context.Service` is two things in one class: an interface, and a key to look it up by. No decorators, no reflection, no container config. And notice the interface spells out how `charge` can fail. That's where checkout's `PaymentDeclined` came from.

**▶ SCREEN:** `src/after/services/Inventory.ts`. Show `static readonly layer` (line 16), then scroll to `layerMemory` (line 67).

A *Layer* is how you build a service. Inventory has two. `Inventory.layer` talks to Postgres. `Inventory.layerMemory` is a `Map`. Same interface, so the code that uses inventory can't tell them apart, and doesn't need to.

**▶ SCREEN:** `Checkout.ts`, lines 31–37.

```ts
static readonly layerNoDeps = Layer.effect(
  Checkout,
  Effect.gen(function*() {
    const inventory = yield* Inventory
    const payments = yield* PaymentGateway
    const shipping = yield* Shipping
    const orders = yield* Orders
```

Checkout asks for what it needs with `yield*`. It doesn't know or care whether inventory is Postgres or a Map.

**▶ SCREEN:** Hover `layerNoDeps`. Show the third type parameter on screen.

Hover the Layer and look at the last type parameter: what it still *requires*. Inventory, PaymentGateway, Shipping, Orders. The type keeps a running list of every dependency that hasn't been supplied yet.

**▶ SCREEN:** `src/after/main.ts`, lines 21–35.

And `main.ts` is the only file in the app that decides which implementations actually run. Repositories on Postgres, checkout on top, routes on top of that. Let's forget one. I'll remove the SQL client.

**▶ SCREEN:** On line 22, delete `.pipe(Layer.provide(SqlLive))`. Save. Squiggle on `BunRuntime.runMain(...)`, line 35. Hover.

```
Type 'SqlClient' is not assignable to type 'never'.
```

"You still need a SqlClient, and you're trying to run this as if you need nothing." That's a runtime "undefined is not a function" at 3am, caught at compile time instead.

**▶ SCREEN:** ⌘Z.

---

## 5. SCHEMA (13:00 – 15:00)

**▶ SCREEN:** `domain.ts`, lines 31–37.

```ts
export const CreateOrder = Schema.Struct({
  productId: ProductId,
  quantity: Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 1, maximum: 10 }))),
  cardToken: Schema.NonEmptyString,
})
```

Those three `if` statements from the before code? This replaces them, and it does more. One definition gives you runtime validation, the TypeScript type (`CreateOrder.Type`), JSON encoding, and the OpenAPI docs we'll open in a few minutes.

Let's send a bad quantity.

**$** `curl -si -XPOST localhost:3460/orders -H 'content-type: application/json' -d '{"productId":"keyboard","quantity":0,"cardToken":"tok_visa"}'`

```
HTTP/1.1 400 Bad Request
```

**▶ SCREEN:** After server pane.

```
HttpApiSchemaError: Payload {
  [cause]: SchemaError: Expected a value between 1 and 10
    at ["quantity"]
```

A 400, and the server knows exactly why: "expected a value between 1 and 10, at quantity". Zero `if`s written.

> ⚠️ **Production note:** right now the response body is *empty*; that message only shows up in the server log. The before server actually returns `{"error":"invalid_body"}` here. Either fix it before recording (so the message reaches the client) or keep it as an honesty moment: *"by default Effect doesn't leak validation details to clients; here's the one line to change that."* Don't say "readable message in the response" over the current behaviour.

**▶ SCREEN:** `domain.ts`, lines 5–10.

```ts
export const ProductId = Schema.String.pipe(Schema.brand("ProductId"))
export const OrderId   = Schema.String.pipe(Schema.brand("OrderId"))
```

One more favourite: branded ids. Both are strings at runtime, but you can't pass a `ProductId` where an `OrderId` is expected.

**▶ SCREEN:** *(Optional, if time)* Type `orders.find(input.productId)` inside `placeOrder`, show the squiggle, undo.

How many times have you shipped a bug where two string ids got swapped? This one's free.

---

## 6. RETRIES & TIMEOUTS AS VALUES (15:00 – 18:00)

**▶ SCREEN:** `Checkout.ts`, lines 41–56.

```ts
payments.charge(amountCents, cardToken).pipe(
  Effect.retry(($) =>
    $(Schedule.exponential("100 millis")).pipe(
      Schedule.jittered,
      Schedule.upTo({ times: 3 }),
      Schedule.while(({ input }) => input._tag === "PaymentUnavailable"),
      Schedule.tap(({ attempt }) => Effect.logWarning(`retrying payment (attempt ${attempt})`)),
    )
  ),
  Effect.timeoutOrElse({
    duration: "3 seconds",
    orElse: () => Effect.fail(new PaymentTimeout()),
  }),
)
```

Here's the retry loop from the before code, as a value. Read it like a sentence. Exponential backoff starting at 100 milliseconds. Add jitter, so a thousand clients don't all retry in lockstep. At most three retries. And only *while* the error is `PaymentUnavailable`.

That last line is why the declined card failed fast. And because `input` is typed, if I misspell `"PaymentUnavailable"` here, the compiler catches it. That's the string compare from line 23, but checked.

Then the timeout. `timeoutOrElse` doesn't just stop listening like `Promise.race` did. It *interrupts* the in-flight attempt. The charge actually stops. And on timeout it fails with our own typed `PaymentTimeout`, which is a 504 for free.

Let's watch it under load. The after server is running with the default chaos: the provider fails half the time.

**$** `bun reset && bun demo after burst`

```
start: keyboard stock=25, orders=0
after: statuses { "201": 10 }
end  : keyboard stock=15, orders=10
```

**▶ SCREEN:** After server pane, scroll through the warnings.

```
WARN (#131): payment provider unavailable
WARN (#131): retrying payment (attempt 1)
WARN (#159): payment provider unavailable
WARN (#159): retrying payment (attempt 2)
```

Ten concurrent orders against a provider that fails half the time, and all ten succeed. Each fiber gets its own numbered id, so you can follow one request's retries through the logs.

*(The burst is random. Some runs end with a 503 when one order loses four coin flips in a row. That's correct behaviour: it gave up after 3 retries. If it happens on camera, say so.)*

---

## 7. STRUCTURED CONCURRENCY: THE MONEY SHOT (18:00 – 21:30)

**▶ SCREEN:** `Checkout.ts`, lines 67–70.

```ts
const [charge, quote] = yield* Effect.all(
  [chargeWithRetry(totalCents, input.cardToken), shipping.fastestQuote],
  { concurrency: "unbounded" },
)
```

Charge and quote in parallel, same as `Promise.all`. One difference: if either one fails, the other is *interrupted*. It doesn't keep running in the background.

**▶ SCREEN:** `src/after/services/Shipping.ts`, lines 24–32.

```ts
fastestQuote: Effect.raceAll(
  carriers.map((carrier) =>
    Effect.sleep(carrier.delayMs).pipe(
      Effect.as<Quote>({ carrier: carrier.name, priceCents: carrier.priceCents }),
      Effect.onInterrupt(() => Effect.log(`${carrier.name} quote cancelled`)),
    )
  ),
)
```

And shipping uses `raceAll`. The moment FedEx wins, the losers get interrupted. I added an `onInterrupt` so we can see it happen.

**▶ SCREEN:** After server pane, any request from the burst.

```
INFO (#29): ups quote cancelled
INFO (#31): dhl quote cancelled
```

Compare that with the before logs, where all three carriers finished on every request. This is *structured concurrency*: no piece of work outlives the thing that asked for it.

**▶ SCREEN:** `Checkout.ts`, lines 62–88. This is the most important code on screen in the whole video, so give it time.

Now the hangup. Here's the workflow:

```ts
yield* inventory.reserve(input.productId, input.quantity)

return yield* Effect.gen(function*() {
  const [charge, quote] = yield* Effect.all(...)
  return yield* orders.create({ ... }).pipe(
    Effect.onError(() => payments.refund(charge.chargeId)),
  )
}).pipe(
  Effect.onError(() => inventory.release(input.productId, input.quantity)),
)
```

Reserve stock. Then everything after that is wrapped in `Effect.onError`, which releases the stock.

Here's the difference from a `catch`. `onError` runs on *any* way an effect can end without succeeding:
1. A typed error, like a declined card. A `catch` handles that too.
2. A defect: an unexpected crash, like the database going away mid-insert.
3. **Interruption.** The client hung up, so the request was cancelled.

A try/catch only ever sees the first one, because the other two aren't thrown at your code. They happen *to* it.

**▶ SCREEN:** Restart both servers with the slow provider, side by side.

**$** `PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0 bun before`
**$** `PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0 bun after`

Payment now takes a second and a half, and never fails. The demo client gives up after 500 milliseconds, like a phone going into a tunnel.

**$** `bun reset && bun demo before hangup`

```
start: keyboard stock=25, orders=0
client gave up after 500ms (the customer sees an error page)
end  : keyboard stock=22, orders=1
```

Stock 22, one order. The customer saw an error and got charged.

**$** `bun reset && bun demo after hangup`

```
start: keyboard stock=25, orders=0
client gave up after 500ms (the customer sees an error page)
end  : keyboard stock=25, orders=0
```

**▶ SCREEN:** Zoom into the after server pane.

```
INFO (#29) http.span=172ms: ups quote cancelled
INFO (#31) http.span=173ms: dhl quote cancelled
INFO (#17) http.span=506ms: released 3x keyboard
INFO (#17) http.span=508ms: Sent HTTP response { "http.status": 499 }
```

Read the timestamps. At about 170 milliseconds the shipping race finished and the losers were cancelled. At about 500 milliseconds the client left, and the server *noticed*. It interrupted the request fiber, which interrupted the in-flight charge, and `onError` released the 3 keyboards. Then it logged a 499, "client closed request".

No charge, no order, stock back where it started. And I didn't write any cancellation code. The `onError` was already there for declined cards. Interruption just flows through the same path.

*(Beat. Let it land.)*

To get this in the before version, you'd thread an `AbortSignal` through every function, the payment SDK, the database driver, and the shipping client, and then remember to check it everywhere.

**▶ SCREEN:** Back to the inner `onError`, line 81.

One more detail: the inner `onError` handles a nastier case. If we've *already charged* the card and then saving the order fails, we refund the charge. Stock is released by the outer one. Two layers of rollback, each exactly where it belongs.

> **Honesty moment** (from building this; keep it, viewers trust it): my first version had a bug. The outer `onError` wrapped only the charge and the quote, not the insert. So if the database insert failed, the stock leaked. The fix was moving `onError` out one level, so it wraps everything after the reservation. In the before code, the same fix means a second try/catch around the insert, with its own refund logic.

---

## 8. HTTPAPI (21:30 – 23:30)

**▶ SCREEN:** `src/after/api.ts`, lines 22–37.

```ts
HttpApiEndpoint.post("create", "/orders", {
  payload: CreateOrder,
  success: Order.pipe(HttpApiSchema.status(201)),
  error: [ProductNotFound, OutOfStock, PaymentDeclined, PaymentUnavailable, PaymentTimeout],
}),
```

This is the API contract. It's pure schemas: no server code, no handlers. The payload is our `CreateOrder` schema, success is an `Order` with a 201, and here's every error this endpoint can return. Each one already knows its own status code.

Because it's just data, the same definition drives three things: the server, a fully typed client, and the OpenAPI docs.

**▶ SCREEN:** Browser at `http://localhost:3460/docs`. Expand `POST /orders`, scroll to the responses.

The docs come free. Look at the responses: 201, 402, 404, 409, 503, 504, each with its schema. I didn't write a single doc annotation, and these can't drift from the code, because they *are* the code.

**▶ SCREEN:** `src/after/http.ts`, lines 19–30.

```ts
return handlers.handleAll({
  create: ({ payload }) => checkout.placeOrder(payload),
  get: ({ params }) => orders.find(params.id),
})
```

And the handlers are one-liners, because the services do the work. `payload` is already validated and typed. If `placeOrder` could fail with an error the contract doesn't list, this wouldn't compile.

---

## 9. TESTING WITHOUT MOCKS (23:30 – 25:30)

**▶ SCREEN:** `test/checkout.test.ts`, lines 20–36.

Back to question three. Here's a fake payment provider for tests:

```ts
const scriptedPayments = (calls: Ref.Ref<number>, outcomes: ReadonlyArray<Outcome>) =>
  Layer.succeed(PaymentGateway, PaymentGateway.of({ charge: ..., refund: () => Effect.void }))
```

It isn't a mock. There's no `jest.mock`, no module patching. It's just another Layer that implements the same `PaymentGateway` interface. You give it a script, say "unavailable, unavailable, ok", and it counts how many times it was called.

**▶ SCREEN:** Lines 40–43.

```ts
const testServices = (payments: Layer.Layer<PaymentGateway>) =>
  Checkout.layerNoDeps.pipe(
    Layer.provideMerge(Layer.mergeAll(Inventory.layerMemory([keyboard]), Orders.layerMemory, payments, Shipping.layer)),
  )
```

This is the real Checkout, the same code that runs in production, on in-memory inventory and orders. Compare it with `main.ts`: same Checkout, different Layers underneath.

**▶ SCREEN:** Lines 68–73.

```ts
test("retries a flaky provider until it succeeds", () =>
  run(["unavailable", "unavailable", "ok"], (calls) =>
    Effect.gen(function*() {
      yield* (yield* Checkout).placeOrder(order)
      expect(yield* Ref.get(calls)).toBe(3)
    })))
```

Two failures, then success: exactly three calls. And the next test, a declined card, asserts exactly *one* call and that the stock came back to 5. That's the retry policy *and* the rollback, tested in about ten lines with no database.

**▶ SCREEN:** Lines 110–122.

And this one goes through HTTP: `HttpApiTest.groups` hands us the typed client against the real routes, with no port and no database. We even get the typed `ProductNotFound` error back on the client side.

**$** `bun test`

```
 6 pass
 0 fail
 15 expect() calls
Ran 6 tests across 1 file. [1493.00ms]
```

Six green, in about a second and a half.

---

## 10. WRAP-UP (25:30 – 26:30)

**▶ SCREEN:** README comparison table, then face cam.

So, the three questions from the start:
1. **How can it fail?** It's in the type, and the compiler holds you to it.
2. **How do you cancel work?** You don't write it. Interruption is built in, and cleanup runs on every way out.
3. **How do you test it?** Swap a Layer.

Effect 4 is an LTS release *(⚠️ confirm the support window before recording; the outline says bug fixes until at least September 2029)*, and HTTP, SQL and the rest now ship inside the `effect` package.

Is it worth it everywhere? No. For a 20-line script, async/await is fine. Effect earns its keep when a workflow has real failure modes, concurrency, and resources to clean up. You know, a checkout.

Repo's in the description. Run the hangup demo yourself, it's the best thirty seconds in the project. And if you want to see this same API side by side with NestJS, let me know in the comments, that's the next one.

**▶ SCREEN:** End card.

---

## Appendix: b-roll and cutaways

- **Postgres row decoding** (`Orders.ts` line 11). Good 20-second aside in section 5 if you run short: the driver returns `timestamptz` as a `Date`, the API uses ISO strings, so `Order.mapFields` derives a row schema instead of retyping it.
- **Retry counts.** Both versions make at most 4 payment calls (1 + 3 retries). Before backs off 200/400/800ms; after starts at 100ms, doubles, and adds jitter. Worth saying if a commenter asks "isn't the before retry the same?" It is the same policy. The difference is what it's allowed to retry, and whether you can test it.
- **The before timeout bug**, not shown live: if `withTimeout` fires, the `catch` releases stock, but the charge keeps running and can succeed. You'd end up charged, with no order and no stock reserved. That's the cold open's cousin. Show it as a text overlay over section 1 if you want.
