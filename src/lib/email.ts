/**
 * Sending email (task 76). One small interface, so the provider can change without
 * touching the digest job. Pick it with EMAIL_PROVIDER:
 *   brevo  — BREVO_API_KEY; the sender address must be verified in Brevo (no domain needed).
 *   resend — RESEND_API_KEY; the sender's domain must be verified in Resend.
 *   fake   — records messages in memory and prints nothing secret (tests, local runs).
 * EMAIL_FROM is the sender address, EMAIL_FROM_NAME the display name (default "JobPilot").
 */

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
  /** Becomes the List-Unsubscribe header, so mail apps can show their own unsubscribe button. */
  unsubscribeUrl?: string;
}
export type SendEmail = (msg: EmailMessage) => Promise<{ id: string }>;

/** retryable: try again later (rate limit, provider down, network). Otherwise fix config first. */
export class EmailError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

type Fetch = typeof fetch;
interface Sender {
  email: string;
  name: string;
}

export function brevoSender(apiKey: string, from: Sender, fetchImpl: Fetch = fetch): SendEmail {
  return async (msg) => {
    const res = await post(fetchImpl, "https://api.brevo.com/v3/smtp/email", { "api-key": apiKey }, {
      sender: { email: from.email, name: from.name },
      to: [{ email: msg.to }],
      subject: msg.subject,
      textContent: msg.text,
      htmlContent: msg.html,
      ...(msg.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${msg.unsubscribeUrl}>` } } : {}),
    });
    return { id: String(res.messageId ?? "") };
  };
}

export function resendSender(apiKey: string, from: Sender, fetchImpl: Fetch = fetch): SendEmail {
  return async (msg) => {
    const res = await post(fetchImpl, "https://api.resend.com/emails", { Authorization: `Bearer ${apiKey}` }, {
      from: `${from.name} <${from.email}>`,
      to: [msg.to],
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
      ...(msg.unsubscribeUrl ? { headers: { "List-Unsubscribe": `<${msg.unsubscribeUrl}>` } } : {}),
    });
    return { id: String(res.id ?? "") };
  };
}

/** Keeps sent messages in `outbox` instead of sending them. */
export function fakeSender(): SendEmail & { outbox: EmailMessage[] } {
  const outbox: EmailMessage[] = [];
  const send = async (msg: EmailMessage) => {
    outbox.push(msg);
    return { id: `fake-${outbox.length}` };
  };
  return Object.assign(send, { outbox });
}

export function getSender(env: Record<string, string | undefined> = process.env): SendEmail {
  const provider = env.EMAIL_PROVIDER?.trim().toLowerCase();
  if (provider === "fake") return fakeSender();
  if (provider !== "brevo" && provider !== "resend") {
    throw new EmailError(`EMAIL_PROVIDER must be brevo, resend or fake (got "${provider ?? ""}").`, false);
  }
  const from = { email: env.EMAIL_FROM?.trim() ?? "", name: env.EMAIL_FROM_NAME?.trim() || "JobPilot" };
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(from.email)) throw new EmailError("EMAIL_FROM must be set to a sender address.", false);
  if (provider === "brevo") return brevoSender(required(env, "BREVO_API_KEY"), from);
  return resendSender(required(env, "RESEND_API_KEY"), from);
}

function required(env: Record<string, string | undefined>, name: string): string {
  const v = env[name]?.trim();
  if (!v) throw new EmailError(`${name} must be set.`, false);
  return v;
}

async function post(fetchImpl: Fetch, url: string, auth: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw new EmailError(`Email provider unreachable: ${e instanceof Error ? e.message : String(e)}`, true);
  }
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    // The provider's message can name the problem (unverified sender, bad key); it never echoes the key.
    const detail = typeof json.message === "string" ? `: ${json.message.slice(0, 200)}` : "";
    throw new EmailError(`Email provider returned ${res.status}${detail}`, res.status === 429 || res.status >= 500);
  }
  return json;
}
