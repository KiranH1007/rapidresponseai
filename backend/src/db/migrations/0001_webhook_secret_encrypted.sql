-- Additive migration: store AES-256-GCM encrypted webhook signing secret
-- alongside signing_secret_hash so persistent PostgreSQL webhook deliveries
-- can compute HMAC-SHA256 signatures after process restarts.

ALTER TABLE webhook_endpoints
    ADD COLUMN IF NOT EXISTS signing_secret_encrypted TEXT;
