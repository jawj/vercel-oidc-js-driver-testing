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
 *   ones, and then identify the relevant pool by connection details.
 * 
 * - (2) We need to store the request context on which the 'release' event gets
 *   emitted (like for pg), and this involves a little mapping dance.
 */

type Snapshot = <T>(fn: () => T) => T;

const querySnapshots = new WeakMap<postgres.QueryTrace, Snapshot>();
const connSnapshots = new Map<number, Snapshot>();
const poolShims = new Map<postgres.Sql, EventEmitter>();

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
    // instead with the DB connection number
    asyncEnd(queryTrace) {
      const runInRequestContext = querySnapshots.get(queryTrace);
      if (runInRequestContext && queryTrace.connection != null) connSnapshots.set(queryTrace.connection, runInRequestContext);
      querySnapshots.delete(queryTrace);
    },
  });

  // turn global postgres:pool events into per-pool 'release' events
  dc.subscribe('postgres:pool', (data) => {
    const { event, connection, host, port, database } = data as postgres.PoolEvent;
    
    // when a connection closes, we should forget its runInRequestContext function
    if (event === 'close' && connection !== null) {
      connSnapshots.delete(connection);
      return;
    
    // when a connection goes idle, we synthesize a 'release' event in the context
    // of the correct incoming request
    } else if (event === 'idle') {
      const runInRequestContext = connection !== null ? connSnapshots.get(connection) : undefined;
      for (const [sql, shim] of poolShims) {
        const match = 
          sql.options.database === database &&
          sql.options.host.some((h, i) => h === host && sql.options.port[i] === port);

        if (match) {
          const emit = () => shim.emit('release');
          runInRequestContext ? runInRequestContext(emit) : emit();
        }
      }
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
