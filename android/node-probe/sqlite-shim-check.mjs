// Prueba aislada sobre SQLite temporal; no toca la instalación del usuario.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const requireApi = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const { PrismaBetterSqlite3 } = await import(pathToFileURL(requireApi.resolve('@prisma/adapter-better-sqlite3')).href);
const adapter = await new PrismaBetterSqlite3({ url: ':memory:' }).connect();
const q = (sql, args = [], argTypes = []) => ({ sql, args, argTypes });
try {
  await adapter.executeScript('CREATE TABLE sample(id INTEGER PRIMARY KEY, name TEXT UNIQUE, payload BLOB)');
  assert.equal(await adapter.executeRaw(q('INSERT INTO sample(id,name,payload) VALUES(?,?,?)', [1, 'Ana', Buffer.from([1,2,3])],
    [{ scalarType:'int', arity:'scalar' }, { scalarType:'string', arity:'scalar' }, { scalarType:'bytes', arity:'scalar' }])), 1);
  const result = await adapter.queryRaw(q('SELECT id,name,payload FROM sample'));
  assert.deepEqual(result.rows[0].slice(0, 2), [1, 'Ana']);
  assert.deepEqual([...result.rows[0][2]], [1,2,3]);
  await assert.rejects(() => adapter.executeRaw(q("INSERT INTO sample(name) VALUES('Ana')")), /UniqueConstraintViolation|UNIQUE constraint failed/);
  const tx = await adapter.startTransaction('SERIALIZABLE');
  await tx.executeRaw(q("INSERT INTO sample(name) VALUES('En transacción')"));
  await tx.executeRaw(q('ROLLBACK')); await tx.rollback();
  assert.equal((await adapter.queryRaw(q('SELECT COUNT(*) AS n FROM sample'))).rows[0][0], 1);
  console.log('Prueba SQLite experimental: operaciones, binarios, unicidad y rollback correctos.');
} finally { await adapter.dispose(); }
