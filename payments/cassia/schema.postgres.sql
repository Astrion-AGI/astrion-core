-- ASTRION Cassia payment persistence (PostgreSQL)
-- Migration is a reviewed schema proposal; apply only after selecting the production DB.

CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL,
  subscription_id UUID NOT NULL,
  provider TEXT NOT NULL CHECK (provider = 'cassia'),
  provider_invoice_id TEXT UNIQUE,
  idempotency_key TEXT NOT NULL,
  plan_code TEXT NOT NULL,
  creation_error TEXT,
  amount NUMERIC(20,6) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'USDT' CHECK (currency = 'USDT'),
  chain TEXT NOT NULL CHECK (chain = 'tron:testnet'),
  status TEXT NOT NULL CHECK (status IN (
    'creating','creation_unknown','pending','observed','needs_review','confirmed','expired','failed'
  )),
  deposit_address TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'cassia'),
  event_type TEXT NOT NULL,
  provider_invoice_id TEXT NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  processing_status TEXT NOT NULL DEFAULT 'received'
    CHECK (processing_status IN ('received','processed','ignored','failed')),
  UNIQUE (provider, event_type, provider_invoice_id)
);

CREATE INDEX IF NOT EXISTS payment_intents_tenant_status_idx
  ON payment_intents (tenant_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS payment_webhook_events_received_idx
  ON payment_webhook_events (received_at DESC);

-- Entitlement activation should update the existing subscription/entitlement
-- tables in the same DB transaction as webhook-event deduplication.
-- Never create a new entitlement directly from untrusted webhook metadata.
