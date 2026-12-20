/**
 * Rapid Response AI — Backend Server Entrypoint
 *
 * Initializes the configured AI provider, constructs the Express app, and
 * manages HTTP server startup and graceful shutdown.
 */

import dotenv from 'dotenv';
import { createApp } from './app.js';
import { createEnterpriseBootstrap } from './enterpriseBootstrap.js';
import { logger } from './middleware/index.js';
import { createAIService } from './services/aiService.js';
import type { AIProvider } from './types/triage.js';

dotenv.config();

const port = process.env.PORT || 3000;

let aiService: AIProvider | null = null;
try {
    aiService = createAIService();
    logger.info({ provider: aiService.name }, 'AI service initialized');
} catch (err) {
    const error = err as Error;
    logger.fatal({ err: error.message }, 'Failed to initialize AI service');
    // Server still starts so deterministic safety fallback & /api/health stay available
}

const enterprise = createEnterpriseBootstrap({ logger });
const app = createApp({ aiService, logger, enterprise: enterprise.hooks });

const server = app.listen(port, () => {
    logger.info({
        port,
        nodeEnv: process.env.NODE_ENV || 'development',
        aiProvider: aiService?.name || 'not initialized',
        persistenceMode: enterprise.persistenceMode,
    }, `🚀 Rapid Response AI server running on http://localhost:${port}`);
});

/**
 * Gracefully drains active HTTP connections and database pools on termination signals.
 *
 * Args:
 *     signal (string): OS signal received (e.g., SIGTERM, SIGINT).
 */
function shutdown(signal: string): void {
    logger.info({ signal }, 'Shutting down server gracefully');
    server.close(() => {
        void enterprise.close().finally(() => {
            process.exit(0);
        });
    });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
