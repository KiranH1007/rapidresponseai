/**
 * Idempotent PostgreSQL Migration Runner
 *
 * Applies `backend/src/db/migrations/*.sql` in lexicographical order inside
 * individual transactions, recording completed versions in `schema_migrations`.
 *
 * Usage:
 *     node backend/dist/db/migrate.js
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config();

/**
 * Runs all pending SQL migrations against the provided PostgreSQL connection string.
 *
 * Args:
 *     connectionString (string): PostgreSQL connection URI.
 *     migrationsDir (string | undefined): Optional override path to SQL migration files.
 *
 * Returns:
 *     Promise<string[]>: Filenames applied during this run.
 */
export async function runMigrations(
    connectionString: string,
    migrationsDir?: string
): Promise<string[]> {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const resolvedDir = migrationsDir ?? path.resolve(currentDir, 'migrations');
    const pool = new pg.Pool({
        connectionString,
        max: 1,
        connectionTimeoutMillis: 10_000,
    });

    const applied: string[] = [];
    const client = await pool.connect();

    try {
        await client.query(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                filename TEXT PRIMARY KEY,
                applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            );
        `);

        const files = fs
            .readdirSync(resolvedDir)
            .filter((name) => name.endsWith('.sql'))
            .sort();

        for (const filename of files) {
            const existing = await client.query(
                'SELECT 1 FROM schema_migrations WHERE filename = $1 LIMIT 1',
                [filename]
            );
            if (existing.rowCount && existing.rowCount > 0) {
                continue;
            }

            const sql = fs.readFileSync(path.join(resolvedDir, filename), 'utf-8');
            await client.query('BEGIN');
            try {
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations (filename) VALUES ($1)', [filename]);
                await client.query('COMMIT');
                applied.push(filename);
            } catch (err) {
                await client.query('ROLLBACK');
                throw err;
            }
        }
        return applied;
    } finally {
        client.release();
        await pool.end();
    }
}

// Run directly when invoked as a CLI script.
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
        console.error('DATABASE_URL is required to run migrations.');
        process.exit(1);
    }
    runMigrations(databaseUrl)
        .then((applied) => {
            console.log(
                applied.length > 0
                    ? `Applied migrations: ${applied.join(', ')}`
                    : 'Database schema is already up to date.'
            );
        })
        .catch((err) => {
            console.error('Migration failed:', err instanceof Error ? err.message : err);
            process.exit(1);
        });
}
