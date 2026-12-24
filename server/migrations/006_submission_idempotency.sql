UPDATE leads
SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id NOT IN (
    SELECT MIN(id)
    FROM leads
    WHERE submission_id IS NOT NULL
    GROUP BY submission_id
  );

CREATE UNIQUE INDEX idx_leads_submission_id
  ON leads (submission_id)
  WHERE submission_id IS NOT NULL;

ALTER TABLE outbox ADD COLUMN idempotency_key TEXT;

CREATE UNIQUE INDEX idx_outbox_idempotency_key
  ON outbox (idempotency_key)
  WHERE idempotency_key IS NOT NULL;
