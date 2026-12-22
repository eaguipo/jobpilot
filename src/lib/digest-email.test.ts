import { describe, expect, it } from "vitest";
import type { Digest } from "./digest";
import { digestSubject, jobLink, renderDigestEmail, unsubscribeLink } from "./digest-email";

const appUrl = "https://jobpilot.example/";
const token = "6f1c2a3b-0000-4000-8000-000000000001";
const empty = { items: [], more: 0 };
const digest: Digest = {
  newMatches: {
    items: [
      { jobId: 7, company: "Acme", title: "Backend Engineer", score: 88 },
      { jobId: 9, company: "Globex", title: "Platform Engineer", score: 61 },
    ],
    more: 0,
  },
  readyForReview: { items: [{ jobId: 7, company: "Acme", title: "Backend Engineer", score: 88 }], more: 0 },
};

describe("links", () => {
  it("point at the job card and the unsubscribe page, without a double slash", () => {
    expect(jobLink(appUrl, 7)).toBe("https://jobpilot.example/jobs#job-7");
    expect(unsubscribeLink(appUrl, "a b")).toBe("https://jobpilot.example/unsubscribe?token=a%20b");
  });
});

describe("digestSubject", () => {
  it("counts both sections, with singular and plural", () => {
    expect(digestSubject(digest)).toBe("JobPilot: 2 new matches, 1 application to review");
  });
  it("leaves out an empty section and counts the overflow", () => {
    expect(digestSubject({ newMatches: { items: digest.newMatches.items.slice(0, 1), more: 0 }, readyForReview: empty })).toBe(
      "JobPilot: 1 new match",
    );
    expect(digestSubject({ newMatches: empty, readyForReview: { items: digest.readyForReview.items, more: 4 } })).toBe(
      "JobPilot: 5 applications to review",
    );
  });
});

describe("renderDigestEmail", () => {
  it("lists each job with its score and link, in text and HTML", () => {
    const { text, html } = renderDigestEmail(digest, { appUrl, unsubscribeToken: token });
    expect(text).toContain("New matches\n- Backend Engineer at Acme (88/100)\n  https://jobpilot.example/jobs#job-7");
    expect(text).toContain("Ready for your review\n- Backend Engineer at Acme (88/100)");
    expect(html).toContain('<a href="https://jobpilot.example/jobs#job-9" style="color:#1d4ed8">Platform Engineer</a> at Globex');
  });

  it("includes the unsubscribe and settings links in both parts", () => {
    const { text, html } = renderDigestEmail(digest, { appUrl, unsubscribeToken: token });
    for (const part of [text, html]) {
      expect(part).toContain(`https://jobpilot.example/unsubscribe?token=${token}`);
      expect(part).toContain("https://jobpilot.example/profile");
    }
  });

  it("leaves out an empty section and links to the rest when a section overflows", () => {
    const d: Digest = { newMatches: { items: digest.newMatches.items, more: 3 }, readyForReview: empty };
    const { text, html } = renderDigestEmail(d, { appUrl, unsubscribeToken: token });
    expect(text).not.toContain("Ready for your review");
    expect(html).not.toContain("Ready for your review");
    expect(text).toContain("- and 3 more: https://jobpilot.example/jobs");
    expect(html).toContain(">and 3 more</a>");
  });

  it("escapes company and title text from pasted job posts", () => {
    const d: Digest = {
      newMatches: { items: [{ jobId: 1, company: `Evil "Co" & <b>`, title: "<script>alert(1)</script>", score: null }], more: 0 },
      readyForReview: empty,
    };
    const { html, text } = renderDigestEmail(d, { appUrl, unsubscribeToken: token });
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;</a> at Evil &quot;Co&quot; &amp; &lt;b&gt;");
    expect(text).toContain("- <script>alert(1)</script> at Evil \"Co\" & <b>\n"); // plain text isn't rendered
    expect(text).not.toContain("/100");
  });
});
