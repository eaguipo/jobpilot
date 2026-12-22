/** Unsubscribe tokens are UUIDs. Anything else is rejected before it reaches the database. */
export const isUnsubscribeToken = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
