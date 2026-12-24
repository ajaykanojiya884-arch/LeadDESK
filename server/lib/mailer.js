// Locally, messages are written to the outbox; production transports should honor the same idempotency key.
export function createMailer(db, { delayMs = 25 } = {}) {
  return {
    async send({ to, subject, body, idempotencyKey }) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (idempotencyKey) {
        db.prepare(
          `INSERT INTO outbox (to_addr, subject, body, idempotency_key)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(idempotency_key) WHERE idempotency_key IS NOT NULL DO NOTHING`,
        ).run(to, subject, body, idempotencyKey);
      } else {
        db.prepare('INSERT INTO outbox (to_addr, subject, body) VALUES (?, ?, ?)').run(to, subject, body);
      }
    },
  };
}
