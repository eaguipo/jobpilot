import type { Digest, DigestItem, DigestSection } from "./digest";

/**
 * Renders a digest (task 76) as an email: subject, plain text and HTML.
 * Company and job titles come from pasted job posts, so everything is escaped in the HTML.
 */

export interface DigestEmail {
  subject: string;
  text: string;
  html: string;
}

/** Link to one job's card on the Jobs page (the card has id="job-<id>"). */
export const jobLink = (appUrl: string, jobId: number) => `${trimSlash(appUrl)}/jobs#job-${jobId}`;
export const unsubscribeLink = (appUrl: string, token: string) =>
  `${trimSlash(appUrl)}/unsubscribe?token=${encodeURIComponent(token)}`;

const trimSlash = (url: string) => url.replace(/\/+$/, "");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const count = (s: DigestSection) => s.items.length + s.more;

export function digestSubject(d: Digest): string {
  const parts: string[] = [];
  if (count(d.newMatches)) parts.push(plural(count(d.newMatches), "new match", "new matches"));
  if (count(d.readyForReview)) parts.push(plural(count(d.readyForReview), "application", "applications") + " to review");
  return `JobPilot: ${parts.join(", ")}`;
}

export function renderDigestEmail(d: Digest, opts: { appUrl: string; unsubscribeToken: string }): DigestEmail {
  const sections = [
    { heading: "New matches", section: d.newMatches },
    { heading: "Ready for your review", section: d.readyForReview },
  ].filter((s) => count(s.section) > 0);
  const jobsUrl = `${trimSlash(opts.appUrl)}/jobs`;
  const unsubscribe = unsubscribeLink(opts.appUrl, opts.unsubscribeToken);
  const settings = `${trimSlash(opts.appUrl)}/profile`;

  const line = (i: DigestItem) => `${i.title} at ${i.company}${i.score !== null ? ` (${i.score}/100)` : ""}`;
  const text = [
    "Here's what's new in JobPilot since your last digest.",
    ...sections.flatMap(({ heading, section }) => [
      "",
      heading,
      ...section.items.map((i) => `- ${line(i)}\n  ${jobLink(opts.appUrl, i.jobId)}`),
      ...(section.more ? [`- and ${section.more} more: ${jobsUrl}`] : []),
    ]),
    "",
    "--",
    "You get this daily digest because you turned it on in JobPilot.",
    `Turn it off: ${unsubscribe}`,
    `Settings: ${settings}`,
  ].join("\n");

  const a = (href: string, label: string) => `<a href="${esc(href)}" style="color:#1d4ed8">${esc(label)}</a>`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:24px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111;line-height:1.5">
<div style="max-width:560px;margin:0 auto">
<p>Here's what's new in JobPilot since your last digest.</p>
${sections
  .map(
    ({ heading, section }) => `<h2 style="font-size:16px;margin:24px 0 8px">${esc(heading)}</h2>
<ul style="padding-left:20px;margin:0">
${section.items
  .map(
    (i) =>
      `<li style="margin:4px 0">${a(jobLink(opts.appUrl, i.jobId), i.title)} at ${esc(i.company)}${
        i.score !== null ? ` <span style="color:#555">(${i.score}/100)</span>` : ""
      }</li>`,
  )
  .join("\n")}${section.more ? `\n<li style="margin:4px 0">${a(jobsUrl, `and ${section.more} more`)}</li>` : ""}
</ul>`,
  )
  .join("\n")}
<hr style="border:none;border-top:1px solid #ddd;margin:32px 0 16px">
<p style="font-size:12px;color:#555">You get this daily digest because you turned it on in JobPilot.
${a(unsubscribe, "Turn it off")} · ${a(settings, "Settings")}</p>
</div>
</body></html>`;

  return { subject: digestSubject(d), text, html };
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
