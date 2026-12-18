import { expect } from 'expect';
import { createPool, Pool, PoolState } from '../src/index.js';
import { TestFactory } from './support/TestFactory.js';

describe('Start/Close', () => {
  let pool;

  beforeEach(() => {
    pool = createPool(new TestFactory());
  });

  afterEach(() => pool.closeAsync(0));

  it('should start on acquire', done => {
    pool.on('start', () => {
      setTimeout(() => done(), 10);
    });
    pool.acquire(() => {});
  });

  it('should start a closed pool again', async () => {
    pool.start();
    await pool.closeAsync();
    pool.start();
  });

  it('should return Promise if no callback given', () => {
    pool.start();
    return pool.closeAsync().then();
  });

  it('should close call callback', done => {
    pool.start();
    pool.close(done);
  });

  it('should wait for given amount of ms before terminate ', async () => {
    pool.start();
    const res = await pool.acquire();
    expect(res).toBeDefined();
    const t = Date.now();
    await pool.closeAsync(500);
    expect(Date.now() - t).toBeGreaterThanOrEqual(500);
  });

  it('should terminate immediately if wait time is 0 ', async () => {
    pool.start();
    const res = await pool.acquire();
    expect(res).toBeDefined();
    const t = Date.now();
    await pool.closeAsync(0);
    expect(Date.now() - t).toBeLessThan(100);
  });

  it('should not leave the close-wait timer active once close() resolves', async () => {
    pool.start();
    const res = await pool.acquire();
    await pool.releaseAsync(res);
    await pool.closeAsync();
    expect((pool as any)._closeWaitTimer).toStrictEqual(undefined);
    expect((pool as any)._houseKeepTimer).toStrictEqual(undefined);
  });

  it('should destroy resources still acquired once terminateWait elapses', async () => {
    const destroyed: number[] = [];
    let n = 0;
    const p = new Pool<number>(
      { create: () => ++n, destroy: r => void destroyed.push(r) },
      { max: 2 },
    );
    const held = await p.acquire();
    const released = await p.acquire();
    await p.releaseAsync(released);
    let terminated = false;
    p.on('terminate', () => (terminated = true));
    await p.closeAsync(100);
    expect(terminated).toStrictEqual(true);
    expect(destroyed.sort()).toStrictEqual([held, released].sort());
    expect(p.size).toStrictEqual(0);
  });

  it('should type close(terminateWait) without callback as a Promise', async () => {
    const p = new Pool<object>({ create: () => ({}), destroy: () => {} });
    p.start();
    const closing: Promise<void> = p.close(0);
    await closing;
    const p2 = new Pool<object>({ create: () => ({}), destroy: () => {} });
    p2.start();
    await p2.close(true);
  });

  it('should not reopen a closed pool on acquire', async () => {
    const p = new Pool<object>({ create: () => ({}), destroy: () => {} });
    await p.releaseAsync(await p.acquire());
    await p.closeAsync();
    await expect(p.acquire()).rejects.toThrow('Pool is closed');
    expect(p.state).toStrictEqual(PoolState.CLOSED);
    expect((p as any)._houseKeepTimer).toStrictEqual(undefined);
    p.start();
    const r = await p.acquire();
    expect(r).toBeDefined();
    await p.closeAsync(0);
  });
});
