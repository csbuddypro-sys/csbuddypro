import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema';

const rawDatabaseUrl = process.env.DATABASE_URL;

let dbInstance: any = null;

const normalizeDatabaseUrl = (value: string) => {
  const url = new URL(value);
  const sslMode = url.searchParams.get('sslmode');
  if (sslMode && ['prefer', 'require', 'verify-ca'].includes(sslMode)) {
    url.searchParams.set('sslmode', 'verify-full');
  }
  return url.toString();
};

const getDb = () => {
  if (!dbInstance) {
    if (!rawDatabaseUrl) {
      throw new Error('DATABASE_URL environment variable is not set. Please add it in the Secrets panel.');
    }
    const databaseUrl = normalizeDatabaseUrl(rawDatabaseUrl);
    const sql = neon(databaseUrl);
    dbInstance = drizzle(sql, { schema });
  }
  return dbInstance;
};

// Export a proxy that lazily initializes the db instance
export const db = new Proxy({} as any, {
  get(target, prop, receiver) {
    const instance = getDb();
    return Reflect.get(instance, prop, receiver);
  },
  apply(target, thisArg, argumentsList) {
    const instance = getDb();
    return Reflect.apply(instance as any, thisArg, argumentsList);
  }
});
