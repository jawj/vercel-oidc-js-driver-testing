import dc from 'node:diagnostics_channel';
import { AsyncLocalStorage } from 'node:async_hooks';
import { EventEmitter } from 'node:events';
import { attachDatabasePool } from '@vercel/functions';
import type postgres from 'postgres';

/**
 * This file shims postgres.js to look like pg, then uses attachDatabasePool on
 * the shim. There are two complications with postgres.js:
 * 
 * - (1) We have to use global diagnostics_channel events, not pool-specific
 *   ones, so we have to work out which pool a connection belongs to. Connection
 *   IDs are unique across all pools in the process, so we do this once per
 *   connection (matching on user, database, host and port) and then look it up
 *   by connection ID.
 * 
 * - (2) We need to store the request context on which the 'release' event gets
 *   emitted (like for pg), and this involves a little mapping dance.
 */

type Snapshot = <T>(fn: () => T) => T;
type Shim = EventEmitter;

// what we know about a connection once it has run a (traced) query
type ConnectionInfo = { shims: Shim[], runInRequestContext: Snapshot };

const querySnapshots = new WeakMap<postgres.QueryTrace, Snapshot>();
const connections = new Map<number, ConnectionInfo>();
const poolShims = new Map<postgres.Sql, Shim>();

let warnedAmbiguous = false;

/**
 * Find the pool shim(s) a connection might belong to. Anything we can't see is
 * treated as a wildcard, so that the failure mode is waiting a little too long
 * (over-matching), never suspending too early (under-matching).
 */
function matchShims({ user, database, host, port }: postgres.QueryTrace): Shim[] {
  const matches: Shim[] = [];
  for (const [sql, shim] of poolShims) {
    const { options } = sql;
    if (options.database !== database) continue;

    // `user` can be a function in postgres.js, in which case we can't compare
    if (user != null && typeof options.user === 'string' && options.user !== user) continue;

    // `host` is null for unix sockets, and (in principle) `port` can be too
    if (host != null && !options.host.some((h, i) => h === host && (port == null || options.port[i] === port))) continue;

    matches.push(shim);
  }
  return matches;
}

let subscribed = false;
function ensureSubscribed() {
  if (subscribed) return;
  subscribed = true;

  // capture each query's request context and associate it with its connection ID
  dc.tracingChannel<postgres.QueryTrace>('postgres:query').subscribe({
    // `start` runs in the correct context -- the current incoming request's --
    // but doesn't yet have a DB connection number we can associate it with, so we 
    // associate it with the queryTrace object instead
    start(queryTrace) {
      const runInRequestContext = AsyncLocalStorage.snapshot();
      querySnapshots.set(queryTrace, runInRequestContext);
    },

    // `asyncEnd` runs in the wrong context -- the TCP socket's, which is probably
    // the first request's -- but we now have the connection number, so we fetch
    // the runInRequestContext function via the queryTrace object, and associate it
    // instead with the DB connection number. The trace also has the user, which
    // pool events don't, so it's the best place to work out which pool(s) the
    // connection belongs to (once per connection, on its first query).
    asyncEnd(queryTrace) {
      const { connection } = queryTrace;
      const runInRequestContext = querySnapshots.get(queryTrace);
      querySnapshots.delete(queryTrace);
      if (connection === null || !runInRequestContext) return;

      const existing = connections.get(connection);
      if (existing) {
        existing.runInRequestContext = runInRequestContext;
        return;
      }

      const shims = matchShims(queryTrace);
      if (shims.length > 1 && !warnedAmbiguous) {
        warnedAmbiguous = true;
        console.warn('Multiple pools share one user/database/host/port: the function may stay alive longer than necessary');
      }
      if (shims.length > 0) connections.set(connection, { shims, runInRequestContext });
    },
  });

  // turn global postgres:pool events into per-pool 'release' events
  dc.subscribe('postgres:pool', (data) => {
    const { event, connection } = data as postgres.PoolEvent;
    if (connection == null) return;

    // when a connection closes, we should forget everything about it
    if (event === 'close') {
      connections.delete(connection);

    // when a connection goes idle, we synthesize a 'release' event in the context
    // of the correct incoming request. postgres.js also emits 'idle' as soon as a
    // connection opens, before it has run anything: we ignore that (we haven't
    // seen the connection yet), and the real one follows after its first query.
    } else if (event === 'idle') {
      const info = connections.get(connection);
      if (!info) return;
      for (const shim of info.shims) info.runInRequestContext(() => shim.emit('release'));
    }
  });
}

// fake a pg.Pool so attachDatabasePool does the heavy lifting
export function attachPostgresJsPool(sql: postgres.Sql) {
  const idleSeconds = sql.options.idle_timeout;
  if (!idleSeconds) console.warn('Pool has no idle_timeout set');
  if (!idleSeconds || poolShims.has(sql)) return;

  // duck-typed PgPool (no `.connect` so attachDatabasePool uses captureRequest()
  // inside the re-entered AsyncLocalStorage snapshot above)
  const shim = Object.assign(new EventEmitter(), {
    options: { idleTimeoutMillis: idleSeconds * 1000 },
  });
  
  attachDatabasePool(shim);
  poolShims.set(sql, shim);

  ensureSubscribed();
}
