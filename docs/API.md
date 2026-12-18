# lightning-pool API Reference

<!--
doc-sync-marker:
  verified_version: 4.15.2
  verified_commit: 1115c594e513a0099d35f6ac1e4c643503092e33
  source_paths: src/pool.ts, src/pool-options.ts, src/pool-request.ts, src/resource-item.ts, src/types.ts, src/constants.ts, src/index.ts

This doc was last read against the source at the commit/version above. In a
future session, before trusting or extending this reference:
  1. Check the repo's current commit: `git rev-parse HEAD`.
  2. If it differs from verified_commit, run
     `git log --oneline <verified_commit>..HEAD -- <source_paths>` (space-
     separated, not comma-separated) to see what changed in the files this
     doc describes.
  3. Update the sections below to match, then update verified_version and
     verified_commit here to the new HEAD before committing.
-->

For an overview, installation, and a quick example, see the [README](../README.md).

## Creating a `Pool` instance

`lightning-pool` exports both a `createPool()` factory function and the `Pool` class itself. Either can be used to
instantiate a pool.

```ts
import { createPool } from 'lightning-pool';
const pool = createPool(factory, options);
```

```ts
import { Pool } from 'lightning-pool';
const pool = new Pool(factory, options);
```

### `factory`

Any object with the following properties:

- `create(info?: {tries: number, maxRetries: number})`: Called when the `Pool` needs a new resource. May return the
  resource directly or a `Promise` that resolves to it. `info` is passed by the `Pool` itself on every attempt, the
  first included - it is not something a caller of `acquire()` passes in. `info.tries` is the number of failed
  attempts so far (`0` on the first); `info.maxRetries` mirrors `acquireMaxRetries`. Throwing (or rejecting with) an
  `AbortError` skips any remaining retries; returning no resource is treated the same.
- `destroy(resource)`: Called when the `Pool` wants to destroy a `resource` (where `resource` is whatever
  `factory.create` returned). May return `void` or a `Promise<void>`.
- `reset(resource)` (optional): Called before a `resource` is returned to the idle pool. May return `void` or a
  `Promise<void>`. If it throws or rejects, the `Pool` destroys and removes the resource instead of returning it to
  the idle pool. Not called for a resource that has reached `maxUses`.
- `validate(resource)` (optional): Called to validate a `resource` before handing it out (see the `validation`
  option). May return `void`, a `boolean`, or a `Promise` of either. If it throws, rejects, or returns or resolves to
  `false`,
  the `Pool` destroys and removes the resource and tries the next one instead.

### `options`

- `acquireMaxRetries`: Total number of `factory.create()` attempts for one resource before the `Pool` gives up and
  returns the error to the caller - the first attempt included, so `3` means up to 2 retries. `0` and `1` both mean a
  single attempt with no retry. (Default `0`)
- `acquireRetryWait`: Time in milliseconds the `Pool` waits between retry attempts. (Default `2000`)
- `acquireTimeoutMillis`: Time in milliseconds an `acquire()` call will wait for a resource before failing with a
  timeout error. (Default `0` - no timeout)
- `fifo`: If `true`, idle resources are handed out in first-in-first-out order (the longest-idle resource first). If
  `false`, last-in-first-out (the most recently released resource first). (Default `true`)
- `idleTimeoutMillis`: The minimum amount of time in milliseconds a resource may sit idle in the `Pool` before the
  housekeeper is allowed to destroy it (subject to `min`/`minIdle`). (Default `30000`)
- `houseKeepInterval`: Time in milliseconds between housekeeping passes, which destroy idle resources past
  `idleTimeoutMillis` without going below `min`/`minIdle`. `0` turns the housekeeper off, so idle resources are never
  evicted. (Default `1000`)
- `min`: Minimum number of resources the `Pool` tries to keep alive in total. Missing resources are created on start,
  after each acquire, and when `min`/`minIdle` change. (Default `0`)
- `minIdle`: Minimum number of resources the `Pool` tries to keep idle (immediately available). (Default `0`)
- `max`: Maximum number of resources the `Pool` will create. (Default `10`)
- `maxQueue`: Maximum number of `acquire()` requests that may be queued/pending at once; further requests fail
  immediately with an error instead of waiting. (Default `1000`)
- `maxUses`: Number of times a resource may be handed out via `acquire()` before the `Pool` retires it - destroys it
  on `release()` instead of returning it to idle, skipping `factory.reset()`. Matches `pg-pool`'s option of the same
  name. (Default `0` - unlimited, a resource is never retired for this reason)
- `validation`: If `true`, the `Pool` calls `factory.validate()` on a resource before handing it out (when the
  factory provides one). If `false`, `validate()` is never called. (Default `true`)

All options can also be read/written after construction via `pool.options.<name>` - see [Properties](#properties).

## Methods

### `pool.acquire()`

Acquires a resource from the `Pool`, or creates a new one if none is idle. Starts a `Pool` that was never started;
on a closed `Pool` it fails with `Pool is closed` until `start()` is called.

```ts
acquire(): Promise<T>;
acquire(callback: Callback): void;
```

```js
const resource = await pool.acquire();
// or, callback style:
pool.acquire((err, resource) => {
  if (err) {
    /* handle error */
  }
});
```

### `pool.release()` / `pool.releaseAsync()`

Releases an acquired resource back to the `Pool` so it can be reused. A resource that has reached `maxUses`, or
whose `factory.reset()` fails, is destroyed instead.

```ts
release(resource: T, callback?: Callback): void;
releaseAsync(resource: T): Promise<void>;
```

`release()` always returns immediately (`undefined`) - it does not wait for `factory.reset()` (if any) to finish. Use
`releaseAsync()` (or pass a `callback`) if you need to know when the release has actually completed.

```js
pool.release(resource);
// or, to wait for completion:
await pool.releaseAsync(resource);
```

### `pool.destroy()` / `pool.destroyAsync()`

Releases, destroys, and removes a resource from the `Pool` entirely (it will not be reused).

```ts
destroy(resource: T, callback?: Callback): void;
destroyAsync(resource: T): Promise<void>;
```

```js
pool.destroy(resource);
// or, to wait for completion:
await pool.destroyAsync(resource);
```

### `pool.isAcquired()`

Returns whether a resource is currently acquired (not yet released or destroyed).

```ts
isAcquired(resource: T): boolean;
```

### `pool.includes()`

Returns whether a resource belongs to this `Pool` (acquired, idle, or otherwise tracked - not yet destroyed).

```ts
includes(resource: T): boolean;
```

### `pool.start()`

Starts the `Pool`: begins creating resources to satisfy `min`/`minIdle`, starts the housekeeper and emits `start`.
A no-op if already started. Throws if the `Pool` is closing.

*Note: calling this explicitly is optional for a new `Pool` - it starts itself the first time `acquire()` is called.
After `close()`, call `start()` to use the `Pool` again: `acquire()` does not reopen it.*

```ts
start(): void;
```

### `pool.close()` / `pool.closeAsync()`

Shuts down the `Pool` and destroys all of its resources. Any `acquire()` call still queued at the time `close()` is
invoked is rejected with an error.

```ts
close(): Promise<void>;
close(callback: Callback): void;
close(terminateWait: number): Promise<void>;
close(terminateWait: number, callback: Callback): void;
close(force: boolean): Promise<void>;
close(force: boolean, callback: Callback): void;

closeAsync(): Promise<void>;
closeAsync(terminateWait?: number): Promise<void>;
closeAsync(force?: boolean): Promise<void>;
```

- `terminateWait` (number): How long, in milliseconds, to wait for acquired resources to be released. Omit (or pass
  no argument) to wait indefinitely. When it elapses, the `Pool` emits `terminate`, destroys the resources still
  acquired (`factory.destroy()`) and then closes.
- `force` (boolean): `true` is shorthand for `terminateWait: 0` (destroy acquired resources immediately, without
  waiting); `false` is shorthand for waiting indefinitely.
- `callback`: If provided, it is called once the `Pool` has fully closed. If omitted, `close()`/`closeAsync()`
  returns a `Promise` instead.

```js
await pool.close(5000); // wait up to 5s for active resources, then destroy them
await pool.close(0); // close immediately, destroying acquired resources without waiting
await pool.close(); // wait indefinitely for active resources to be released
```

## Properties

- `acquired` (`number`): Number of resources currently acquired. A resource being validated is not counted.
- `available` (`number`): Number of idle resources.
- `creating` (`number`): Number of resources currently being created.
- `pending` (`number`): Number of `acquire()` requests currently queued/being processed. A request that hits
  `acquireTimeoutMillis` leaves the queue at once and is no longer counted.
- `size` (`number`): Total number of resources in the `Pool`, idle, acquired or being validated. A resource still being created is not
  counted until `factory.create()` resolves - see `creating`.
- `state` (`PoolState`): Current lifecycle state of the `Pool` - see [`PoolState`](#poolstate) below.
- `options` (`PoolOptions`): A live, mutable options object - every option above is a get/set property on it, and
  changes take effect immediately (e.g. `pool.options.max = 20`).

## Events

`Pool` extends `EventEmitter` and emits the following events:

- `start`: The `Pool` has started.
- `closing`: The `Pool` has begun shutting down (emitted at the start of `close()`).
- `close`: The `Pool` has finished shutting down and all resources have been destroyed.
- `terminate`: Emitted when `close()`'s `terminateWait` elapses; the resources still acquired are then destroyed.
- `create(resource)`: A new resource was created and added to the `Pool`.
- `error(err, info)`: `factory.create()` failed. `info` is `{ requestTime, tries, maxRetries }`.
- `acquire(resource)`: A resource was handed out to a caller.
- `return(resource)`: A previously-acquired resource was released back to the idle pool.
- `destroy(resource)`: A resource was destroyed and removed from the `Pool`.
- `destroy-error(err, resource)`: `factory.destroy()` failed while destroying a resource.
- `validate-error(err, resource)`: `factory.validate()` failed (or returned `false`) while validating a resource on
  borrow; the resource is destroyed and the `Pool` tries the next one.
- `request-timeout`: An `acquire()` call timed out (see `acquireTimeoutMillis`).

```js
pool.on('acquire', resource => {
  /* ... */
});
pool.on('destroy-error', (err, resource) => {
  /* log it */
});
```

## `PoolState`

The `state` property (and the `PoolState` enum exported from the package):

- `IDLE` (`0`): The `Pool` has not been started yet.
- `STARTED` (`1`): The `Pool` is running.
- `CLOSING` (`2`): Shutdown is in progress.
- `CLOSED` (`3`): The `Pool` has fully shut down. `acquire()` fails until `start()` is called, which brings it back
  to `STARTED`.

## `ResourceState`

Internal per-resource state, also exported as an enum (mostly useful when inspecting events or writing tests):

- `IDLE` (`0`): The resource is idle and available for `acquire()`.
- `ACQUIRED` (`1`): The resource is currently acquired by a caller.
- `VALIDATION` (`2`): The resource is being validated (see the `validation` option) before being handed out.
