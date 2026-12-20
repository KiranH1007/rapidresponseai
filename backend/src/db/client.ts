/**
 * Bounded PostgreSQL & Drizzle ORM Client Factory
 *
 * Enforces explicit pool limits and timeouts so database stalls never exhaust
 * server memory or hold incident-triage HTTP connections open indefinitely.
 */

import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

export const DEFAULT_DB_POOL_MAX = 10;
export const DEFAULT_DB_CONNECTION_TIMEOUT_MS = 5_000;
export const DEFAULT_DB_IDLE_TIMEOUT_MS = 30_000;

export interface DatabaseClientOptions {
    connectionString?: string;
    max?: number;
    connectionTimeoutMillis?: number;
    idleTimeoutMillis?: number;
    ssl?: pg.PoolConfig['ssl'];
}

export type EnterpriseDatabase = NodePgDatabase<typeof schema>;

export interface DatabaseClient {
    pool: pg.Pool;
    db: EnterpriseDatabase;
    close(): Promise<void>;
}

/**
 * Creates a bounded `pg.Pool` wrapped in a typed Drizzle ORM instance.
 *
 * Args:
 *     options (DatabaseClientOptions): Pool sizing, timeout, and connection settings.
 *
 * Returns:
 *     DatabaseClient: Managed pool, Drizzle instance, and graceful `close()` hook.
 *
 * Raises:
 *     Error: If neither `options.connectionString` nor `process.env.DATABASE_URL` is set.
 */
export function createDatabaseClient(options: DatabaseClientOptions = {}): DatabaseClient {
    const connectionString = options.connectionString ?? process.env.DATABASE_URL;
    if (!connectionString) {
        throw new Error('DATABASE_URL is required to initialize the PostgreSQL client.');
    }

    const pool = new pg.Pool({
        connectionString,
        // Cap concurrent connections to stay within managed Postgres limits under burst load.
        max: options.max ?? Number(process.env.DB_POOL_MAX || DEFAULT_DB_POOL_MAX),
        connectionTimeoutMillis:
            options.connectionTimeoutMillis ??
            Number(process.env.DB_CONNECTION_TIMEOUT_MS || DEFAULT_DB_CONNECTION_TIMEOUT_MS),
        idleTimeoutMillis:
            options.idleTimeoutMillis ??
            Number(process.env.DB_IDLE_TIMEOUT_MS || DEFAULT_DB_IDLE_TIMEOUT_MS),
        ssl: options.ssl,
    });

    const db = drizzle(pool, { schema });

    return {
        pool,
        db,
        async close(): Promise<void> {
            await pool.end();
        },
    };
}
