// SOLO PRUEBA: adaptador mínimo para evaluar Prisma con node:sqlite; no usar en producción.
import { DatabaseSync } from 'node:sqlite';

const sqliteNames = new Map([[2067, 'SQLITE_CONSTRAINT_UNIQUE'], [1555, 'SQLITE_CONSTRAINT_PRIMARYKEY'],
  [1299, 'SQLITE_CONSTRAINT_NOTNULL'], [787, 'SQLITE_CONSTRAINT_FOREIGNKEY'], [1811, 'SQLITE_CONSTRAINT_TRIGGER'], [5, 'SQLITE_BUSY']]);
function mapError(error) {
  if (error && typeof error === 'object' && typeof error.errcode === 'number')
    error.code = sqliteNames.get(error.errcode) ?? `UNKNOWN_SQLITE_ERROR_${error.errcode}`;
  throw error;
}
class Statement {
  constructor(statement, safe) {
    this.stmt = statement;
    this.stmt.setReadBigInts(safe);
    this.stmt.setReturnArrays(true);
    this.args = [];
    this.reader = this.stmt.columns().length > 0;
  }
  bind(args) { this.args = args; return this; }
  columns() { return this.stmt.columns(); }
  raw() { return this; }
  all() {
    try { return this.stmt.all(...this.args).map((row) => row.map((value) => value instanceof Uint8Array ? Buffer.from(value) : value)); }
    catch (error) { return mapError(error); }
  }
  run() {
    try { const result = this.stmt.run(...this.args); return { changes: Number(result.changes), lastInsertRowid: result.lastInsertRowid }; }
    catch (error) { return mapError(error); }
  }
}
export default class Database {
  constructor(path, options = {}) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=${Number.isFinite(options.timeout) ? Math.max(0, Math.floor(options.timeout)) : 5000}`);
    this.safe = false;
  }
  defaultSafeIntegers(value) { this.safe = Boolean(value); return this; }
  prepare(sql) { try { return new Statement(this.db.prepare(sql), this.safe); } catch (error) { return mapError(error); } }
  exec(sql) { try { this.db.exec(sql); return this; } catch (error) { return mapError(error); } }
  close() { this.db.close(); }
}
