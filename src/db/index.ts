import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from './schema';

const databaseUrl = process.env.DATABASE_URL;

let dbInstance: any = null;

const getDb = () => {
  if (!dbInstance) {
    if (!databaseUrl) {
      throw new Error('DATABASE_URL environment variable is not set. Please add it in the Secrets panel.');
    }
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
