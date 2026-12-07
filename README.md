# Vercel OIDC connection examples for JS Postgres drivers

There are 28 usable combinations of:

* 3 Vercel function types: Node.js/Fluid, Node.js/non-Fluid, and Edge (details below)
* 2 auth types: OIDC and long-lived tokens
* 7 supported JS drivers/ORMs: @neondatabase/serverless (WebSockets), @neondatabase/serverless (http), pg, postgres.js, drizzle, Prisma 7, Prisma 8

(Not 42, because only the two @neondatabase/serverless transports work on Edge).

This repo has 8 examples:

* Function types: Node.js/Fluid and Edge, but not Node.js/non-Fluid
* Auth types: OIDC, but not long-lived tokens
* Drivers/ORMs: @neondatabase/serverless (both transports) on Edge, and all except @neondatabase/serverless (http) on Node.js/Fluid

See [/api/node](/api/node) and [/api/edge](/api/edge).


## Vercel function types

### Node.js, Fluid compute

The current default and 'blessed' path. Compute can stay alive between function invocations/requests.

The `@neondatabase/serverless` driver could be used here, but has no real advantage over an ordinary TCP driver.

* A database pool is created in the global scope.

* **Suspension.** The pool is registered with `attachDatabasePool` from `@vercel/functions`. This ensures that the function does not suspend until every client connection in the pool should have been closed. It does this by reading the pool's idle timeout on every client `release` event, and using the function's `waitUntil` to keep it alive for 100ms beyond that point (but only if both `VERCEL_URL` and `VERCEL_REGION` environment variables are set). See [Vercel's docs](https://vercel.com/kb/guide/connection-pooling-with-functions) and the [`attachDatabasePool` source](node_modules/@vercel/functions/db-connections/index.js).

  - It's important to set an explicit idle timeout on the pool. Vercel suggests 5s, which is shorter than most drivers' (often unbounded) defaults.

  - Prior to `@vercel/functions` 3.11.3, timer state was global, so it was important not to register multiple pools that have different timeouts: for multiple Postgres databases, or for Postgres and also Redis, say. That is no longer a concern.

  - Not all drivers are supported by `attachDatabasePool`. The call should throw on unsupported drivers. A fallback is to mimic its `waitUntil` logic manually, as long as a pool's `release` event is observable.
  
  - A notable unsupported case is postgres.js, which historically did not have a simple pool `release` event. As of v4, it has tracing capabilities that allow us to shim one: see [lib/postgresjs-attach.ts](lib/postgresjs-attach.ts).

* **Termination.** It's possible we should handle termination separately: something like `process.on('SIGTERM', () => { pool.end(); });`. Vercel [mentions this](https://vercel.com/changelog/vercel-functions-now-support-graceful-shutdown) as a use for the `SIGTERM` hook, but it's not included in Vercel's database examples above. We get up to 500ms after the SIGTERM signal to clean up. If sockets are guaranteed closed on termination (as [Malte says they are](https://vercel.com/blog/the-real-serverless-compute-to-database-connection-problem-solved)) then it should be OK to ignore this.


### Node.js, non-Fluid

**Examples not provided.**

Older but still supported. Historically implemented on top of AWS Lambda.

A TCP-based database pool created in the global scope should work: keepalive probes might be ACKed in the suspended state, but even if they're not, the standard timeout period is 2 hours. However, connected clients are effectively leaked while the function is in a suspended state, [because their idle timeouts don't fire](https://vercel.com/blog/the-real-serverless-compute-to-database-connection-problem-solved). That's probably OK for connections via an external pooler, but probably not OK for direct connections, which are much more limited.

Assume that `@neondatabase/serverless` WebSocket connections should be created and torn down per request. That's because pools created in the global scope might not persist across suspensions, depending on the WebSocket ping/pong behaviour of both the Neon proxy and the WebSocket client implementation used by Vercel.

For both TCP and WebSockets, it's also possible to use a database pool, or one or more individual clients, that are created and torn down per-request. This is simple but inefficient. Either an ordinary driver or `@neondatabase/serverless` can be used. The serverless driver WebSocket implementation is optimized to connect faster than standard TCP drivers, but HTTP is likely the most efficient of all if only one or two queries will be run (and interactive transactions are not required).


### Edge

Limited and deprecated. Next.js 16.3 dropped `runtime = 'edge'` support. Historically implemented on top of Cloudflare Workers.

No TCP, so only `@neondatabase/serverless` plus the ORMs that can use it are available, over either HTTP or WebSockets. 

Assume that WebSocket pools or clients should be created and torn down per-request (this has certainly been true in the past).

The serverless driver WebSocket implementation is optimized for relatively fast connections, but HTTP is likely more efficient if only one or two queries will be run (and interactive transactions are not required).


## Specifying the function type

Edge vs Node.js is specified within the function source. Node.js is the default. For Edge:

```js
export const config = { runtime: 'edge' };
```

Fluid vs non-Fluid Node.js is specified per-project. Fluid is the default. For non-Fluid, in `vercel.json`:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "fluid": false
}
```
