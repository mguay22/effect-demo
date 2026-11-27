# Video outline: Effect in 2026 (v4), from async/await to Effect

**Hook (0:00):** "This checkout endpoint looks fine. It passes code review. And it
just charged a customer who saw an error page." Run `bun demo before hangup`.

## 1. The "before" code (2 min)
- Walk `src/before/main.ts` top to bottom. Nothing outrageous: it's normal code.
- Point out each pain point as you go:
  - `catch (err: any)` and `toResponse()` mapping errors by string. A typo compiles.
  - The hand-rolled retry: which errors are retryable? Lives in a string compare.
  - `withTimeout`: the timer is never cleared and the work is never cancelled.
  - `Promise.race` in shipping: run a request, show all three carriers logging.
  - The `catch` rollback only sees thrown errors. A client hangup isn't an error.
  - Global `sql`: how would you test `createOrder` without a database?

## 2. What is an Effect? (2 min)
- `Effect<Success, Error, Requirements>`: a *description* of a program, not a running Promise.
- Show `Checkout["placeOrder"]`'s type: every failure is listed.
- `Effect.gen` + `yield*` ≈ `async` + `await`. Same shape, more information.

## 3. Typed errors (3 min) `src/after/domain.ts`
- `Schema.TaggedError` with `httpApiStatus`. The error *is* the status mapping.
- In `Checkout.ts`: delete a member from `CheckoutError` and watch it fail to compile.
- Run `bun demo after declined` → `402 { _tag: "PaymentDeclined" }`.

## 4. Services & Layers: dependency injection without decorators (3 min)
- `Context.Service` in `PaymentGateway.ts`: an interface + a key.
- `Layer` = how to build it. `Inventory.layer` (Postgres) vs `Inventory.layerMemory`.
- `main.ts` is the only place that picks implementations.
- Hover a Layer's type to show what it still *requires*. Forget one and the compiler tells you.

## 5. Schema (2 min)
- One `CreateOrder` schema → runtime validation, the TS type, OpenAPI docs.
- `curl` with `quantity: 0` → 400 with a readable message, zero `if`s written.
- Branded ids: `ProductId` can't be passed as an `OrderId`.

## 6. Retries & timeouts as values (3 min) `Checkout.ts`
- `Schedule.exponential` → `jittered` → `upTo({ times: 3 })` → `while(PaymentUnavailable)`.
- Declined cards fail fast; only the transient error retries.
- `Effect.timeoutOrElse` actually *interrupts* the in-flight attempt.
- Run `bun after` with the default chaos and watch the retry logs.

## 7. Structured concurrency (3 min)
- `Effect.all(..., { concurrency: "unbounded" })` for charge + quote.
- `Shipping.ts` `Effect.raceAll`: losers log "quote cancelled". Compare with the before logs.
- **The money shot:** `Effect.onError` releases stock on errors, defects, *and* interruption.
  - `PAYMENT_LATENCY_MS=1500 PAYMENT_FAILURE_RATE=0` for both servers.
  - `bun demo before hangup` → stock 22, 1 order (customer charged, saw an error).
  - `bun demo after hangup` → stock 25, 0 orders, server logs 499 + "released 3x keyboard".

## 8. HttpApi (2 min) `api.ts`, `http.ts`
- The contract is pure schemas, shared by server, typed client and OpenAPI.
- Open `http://localhost:3460/docs`. Errors are documented per endpoint for free.
- Handlers are one-liners because the services do the work.

## 9. Testing without mocks (2 min) `test/checkout.test.ts`
- `scriptedPayments`: a Layer, not a mock. "unavailable, unavailable, ok" → 3 calls.
- The same Checkout code as production, different Layers underneath.
- `HttpApiTest.groups`: a typed client against the real routes, no port, no DB.
- `bun test` → 6 green.

## 10. Wrap-up (1 min)
- Effect 4 is LTS (bug fixes until at least Sept 2029); `http`, `sql`, and the rest now ship inside `effect`.
- When it's worth it: workflows with failure modes, concurrency, and resources.
  Probably not for a 20-line script.
- CTA: repo link, NestJS comparison video idea for next time.

---

### Gotchas found while building (good b-roll / honesty moments)
- My first Effect version had a bug: the rollback only wrapped charge+quote, so a
  failed DB insert leaked stock. Moving `onError` out one level fixed it, and the
  same fix in the "before" code means adding a second try/catch.
- Postgres returns `timestamptz` as a `Date` while the JSON API uses ISO strings;
  `Orders.ts` derives a row schema with `Order.mapFields` instead of retyping it.
