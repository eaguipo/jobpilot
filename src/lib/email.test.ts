import { describe, expect, it } from "vitest";
import { brevoSender, EmailError, fakeSender, getSender, resendSender, type EmailMessage } from "./email";

const msg: EmailMessage = { to: "sam@example.com", subject: "Hi", text: "plain", html: "<p>html</p>", unsubscribeUrl: "https://app/unsubscribe?token=t" };
const from = { email: "jobpilot@example.com", name: "JobPilot" };

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: RequestInit }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}
const sentBody = (calls: { init: RequestInit }[]) => JSON.parse(String(calls[0].init.body));

describe("brevoSender", () => {
  it("posts the message with the API key header and List-Unsubscribe", async () => {
    const { f, calls } = fakeFetch(201, { messageId: "<abc@brevo>" });
    expect(await brevoSender("key-1", from, f)(msg)).toEqual({ id: "<abc@brevo>" });
    expect(calls[0].url).toBe("https://api.brevo.com/v3/smtp/email");
    expect((calls[0].init.headers as Record<string, string>)["api-key"]).toBe("key-1");
    expect(sentBody(calls)).toEqual({
      sender: from,
      to: [{ email: "sam@example.com" }],
      subject: "Hi",
      textContent: "plain",
      htmlContent: "<p>html</p>",
      headers: { "List-Unsubscribe": "<https://app/unsubscribe?token=t>" },
    });
  });
});

describe("resendSender", () => {
  it("posts the message with a bearer token", async () => {
    const { f, calls } = fakeFetch(200, { id: "re_1" });
    expect(await resendSender("key-2", from, f)({ ...msg, unsubscribeUrl: undefined })).toEqual({ id: "re_1" });
    expect(calls[0].url).toBe("https://api.resend.com/emails");
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe("Bearer key-2");
    expect(sentBody(calls)).toEqual({ from: "JobPilot <jobpilot@example.com>", to: ["sam@example.com"], subject: "Hi", text: "plain", html: "<p>html</p>" });
  });
});

describe("provider errors", () => {
  const fails = async (status: number) => {
    const { f } = fakeFetch(status, { message: "sender not verified" });
    return brevoSender("k", from, f)(msg).then(
      () => null,
      (e: EmailError) => e,
    );
  };
  it("marks rate limits and provider outages as retryable", async () => {
    expect((await fails(429))?.retryable).toBe(true);
    expect((await fails(503))?.retryable).toBe(true);
  });
  it("marks bad requests and bad keys as permanent, with the provider's message", async () => {
    const e = await fails(400);
    expect(e?.retryable).toBe(false);
    expect(e?.message).toBe("Email provider returned 400: sender not verified");
    expect((await fails(401))?.retryable).toBe(false);
  });
  it("treats a network failure as retryable", async () => {
    const f = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(brevoSender("k", from, f)(msg)).rejects.toMatchObject({ retryable: true });
  });
});

describe("fakeSender", () => {
  it("keeps messages instead of sending them", async () => {
    const send = fakeSender();
    expect(await send(msg)).toEqual({ id: "fake-1" });
    expect(send.outbox).toEqual([msg]);
  });
});

describe("getSender", () => {
  it("needs a known provider, a sender address and that provider's key", () => {
    expect(() => getSender({})).toThrow("EMAIL_PROVIDER must be brevo, resend or fake");
    expect(() => getSender({ EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "k" })).toThrow("EMAIL_FROM must be set");
    expect(() => getSender({ EMAIL_PROVIDER: "brevo", EMAIL_FROM: "a@b.co" })).toThrow("BREVO_API_KEY must be set");
    expect(() => getSender({ EMAIL_PROVIDER: "resend", EMAIL_FROM: "a@b.co" })).toThrow("RESEND_API_KEY must be set");
    expect(typeof getSender({ EMAIL_PROVIDER: " Brevo ", EMAIL_FROM: "a@b.co", BREVO_API_KEY: "k" })).toBe("function");
    expect(typeof getSender({ EMAIL_PROVIDER: "fake" })).toBe("function");
  });
});
