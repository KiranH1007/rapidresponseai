/**
 * Rapid Response AI — Backend Server Entrypoint
 *
 * Initializes the configured AI provider, constructs the Express app, and
 * manages HTTP server startup and graceful shutdown.
 */

import dotenv from 'dotenv';
import { createAIService } from './server/aiService.mjs';
import { createApp } from './server/app.mjs';
import { logger } from './server/middleware.mjs';

dotenv.config();

const port = process.env.PORT || 3000;

let aiService = null;
try {
    aiService = createAIService();
    logger.info({ provider: aiService.name }, 'AI service initialized');
} catch (err) {
    logger.fatal({ err: err.message }, 'Failed to initialize AI service');
    // Server still starts so deterministic safety fallback & /api/health stay available
}

const app = createApp({ aiService, logger });

const server = app.listen(port, () => {
    logger.info({
        port,
        nodeEnv: process.env.NODE_ENV || 'development',
        aiProvider: aiService?.name || 'not initialized',
    }, `🚀 Rapid Response AI server running on http://localhost:${port}`);
});

/**
 * Gracefully drains active HTTP connections on termination signals.
 *
 * Args:
 *     signal (string): OS signal received (e.g., SIGTERM, SIGINT).
 */
function shutdown(signal) {
    logger.info({ signal }, 'Shutting down server gracefully');
    server.close(() => {
        process.exit(0);
    });
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;
