import { describe, expect, it } from 'vitest';
import { redisConnection } from './queues.js';

describe('redisConnection', () => {
  it('lee host y puerto', () => {
    expect(redisConnection('redis://redis:6380')).toMatchObject({ host: 'redis', port: 6380, db: 0 });
  });
  it('usa 6379 por defecto y lee usuario, clave y base', () => {
    expect(redisConnection('redis://user:p%40ss@localhost/2')).toMatchObject({
      host: 'localhost',
      port: 6379,
      username: 'user',
      password: 'p@ss',
      db: 2,
    });
  });
  it('BullMQ exige maxRetriesPerRequest null', () => {
    expect(redisConnection('redis://localhost:6379').maxRetriesPerRequest).toBeNull();
  });
});
