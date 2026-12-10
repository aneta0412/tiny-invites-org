// api/pod-enquiry.js
// Selfie Pod "Check my date" form: checks the date and the email address,
// then sends the customer a friendly "your date is pencilled in" email through Resend.
// Your own copy of every enquiry still comes from Formspree, as before.
//
// Needs the RESEND_API_KEY environment variable in Vercel (the same one the RSVP emails use).
// To block more dates, add another ["first-day", "last-day"] pair to UNAVAILABLE
// (and the same pair in photos.html so the page message matches).

import { promises as dns } from 'node:dns';

const UNAVAILABLE = [['2027-01-07', '2027-02-10']];
const FROM = process.env.POD_FROM_EMAIL || 'Aneta at Tiny Invites Selfie Pod <hello@tinyinvites.org>';
const REPLY_TO = 'hello@tinyinvites.org';
const SITE = 'https://photos.tinyinvites.org';
const PHONE = '07925 749815';

// Common email domains, used to spot typos such as "gmial.com"
const COMMON_DOMAINS = ['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'live.com',
  'live.co.uk', 'yahoo.com', 'yahoo.co.uk', 'icloud.com', 'me.com', 'aol.com', 'btinternet.com', 'sky.com',
  'virginmedia.com', 'talktalk.net', 'msn.com', 'protonmail.com', 'proton.me'];

// Best-effort limit so the form can't be used to fire off lots of emails: 3 emails per visitor per 10 minutes
const recent = new Map();
function tooMany(ip) {
  const now = Date.now(), windowMs = 10 * 60 * 1000;
  const list = (recent.get(ip) || []).filter(t => now - t < windowMs);
  if (list.length >= 3) { recent.set(ip, list); return true; }
  list.push(now); recent.set(ip, list);
  return false;
}

function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

function suggestDomain(domain) {
  if (COMMON_DOMAINS.includes(domain)) return null;
  let best = null, bestD = 3;
  for (const c of COMMON_DOMAINS) { const dd = editDistance(domain, c); if (dd < bestD) { bestD = dd; best = c; } }
  return bestD <= 2 ? best : null;
}

async function domainAcceptsMail(domain) {
  try {
    const mx = await dns.resolveMx(domain);
    if (mx && mx.length) return true;
  } catch (e) {
    if (e.code === 'ENOTFOUND') return false;            // the domain doesn't exist
    if (e.code !== 'ENODATA') return true;               // DNS hiccup: don't block a real customer
  }
  try { const a = await dns.resolve4(domain); return a.length > 0; }
  catch (e) { return e.code !== 'ENOTFOUND' && e.code !== 'ENODATA'; }
}

function niceDate(iso, withDay = true) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric', ...(withDay ? { weekday: 'long' } : {}),
  });
}

function rangeText(r) {
  const sameYear = r[0].slice(0, 4) === r[1].slice(0, 4);
  const [y, m, d] = r[0].split('-').map(Number);
  const first = sameYear
    ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long' })
    : niceDate(r[0], false);
  return `${first} to ${niceDate(r[1], false)}`;
}

function todayLondon() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date()); // YYYY-MM-DD
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function buildEmail({ name, status, date, pkg }) {
  const hi = `Hi ${name},`;
  const packages = [
    ['Standard', '2.5 hours of unlimited photos, with a custom start screen, studio lighting, instant sharing and an online gallery. From £200.'],
    ['Premium', '4 hours, plus 60 square instant-style prints for your guests to keep. From £280.'],
  ];
  const chosen = pkg === 'Standard' || pkg === 'Premium' ? `You mentioned the ${pkg} package, so I'll quote for that.` : '';
  let subject, paras, after = [], showPackages = false;

  if (status === 'free') {
    subject = `Good news: ${niceDate(date)} is free for the Selfie Pod`;
    paras = [
      `Thanks for checking your date with the Tiny Invites Selfie Pod. Good news: ${niceDate(date)} is free on my side, so I've pencilled it in for you.`,
      'Here is what the pod could be for your party:',
    ];
    showPackages = true;
    after = [
      'Set-up, breakdown and travel within 50 miles of Stratford-upon-Avon are included.',
      `I'll send you a personal quote, usually the same day. ${chosen} If you reply with where the party is and roughly what time, I can make it exact.`.replace(/\s+/g, ' ').trim(),
      "No pressure at all: nothing is booked until you're happy and pay a small deposit.",
    ];
  } else if (status === 'unavailable') {
    const r = UNAVAILABLE.find(x => date >= x[0] && date <= x[1]);
    subject = 'About your Selfie Pod date';
    paras = [
      `Thanks for checking your date with the Tiny Invites Selfie Pod. I'm sorry, ${niceDate(date)} isn't available: I'm not taking bookings from ${rangeText(r)}.`,
      "If your date is flexible, just reply with one or two other dates and I'll check them for you, usually the same day.",
    ];
  } else {
    subject = 'Thanks for your Selfie Pod enquiry';
    paras = [
      'Thanks for getting in touch about the Tiny Invites Selfie Pod.',
      "Just reply with your party date and where it is, and I'll come back to you with availability and a quote, usually the same day.",
    ];
  }

  const sign = ['Aneta', 'Tiny Invites Selfie Pod', `${SITE.replace('https://', '')} · ${PHONE}`];

  const text = [hi, '', ...paras.flatMap(p => [p, '']),
    ...(showPackages ? packages.map(([n, d]) => `• ${n}: ${d}`).concat(['']) : []),
    ...after.flatMap(p => [p, '']), ...sign].join('\n');

  const P = t => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#3d3328">${esc(t)}</p>`;
  const html = `<!DOCTYPE html><html lang="en-GB"><body style="margin:0;background:#f7f2e9;padding:24px 12px;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fffdf8;border:1px solid #eadfc9;border-radius:14px">
<tr><td style="background:#121010;border-radius:14px 14px 0 0;padding:18px 26px;color:#e3bd78;font-size:12px;letter-spacing:3px;text-transform:uppercase;font-weight:bold">Tiny Invites Selfie Pod</td></tr>
<tr><td style="padding:26px 26px 10px">
${P(hi)}${paras.map(P).join('')}
${showPackages ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 16px">${packages.map(([n, d]) =>
  `<tr><td style="padding:12px 14px;border:1px solid #eadfc9;border-radius:10px;background:#fbf6ee;font-size:14px;line-height:1.55;color:#3d3328"><strong style="color:#121010">${esc(n)}</strong><br>${esc(d)}</td></tr><tr><td style="height:8px"></td></tr>`).join('')}</table>` : ''}
${after.map(P).join('')}
<p style="margin:18px 0 0;font-size:15px;line-height:1.5;color:#3d3328">Aneta<br><span style="color:#8c7b63;font-size:13px">Tiny Invites Selfie Pod · <a href="${SITE}" style="color:#9a7036">${SITE.replace('https://', '')}</a> · ${PHONE}</span></p>
</td></tr><tr><td style="padding:14px 26px 22px;font-size:11px;color:#a8998a">You're getting this one email because you checked a date on our website. Just reply if you have any questions.</td></tr>
</table></td></tr></table></body></html>`;

  return { subject, text, html };
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'method' });

  let b;
  try { b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); }
  catch (e) { return res.status(400).json({ ok: false, error: 'bad request' }); }   // malformed JSON: answer cleanly instead of crashing
  if (!b || typeof b !== 'object') return res.status(400).json({ ok: false, error: 'bad request' });
  if (b._gotcha) return res.status(200).json({ ok: true, status: 'ignored', emailed: false }); // bot

  // Name: short plain text only
  const name = String(b.name || '').replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+|www\.\S+|[<>]/gi, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!name) return res.status(400).json({ ok: false, error: 'name' });

  // Email: format, typo check and a real mail domain
  const email = String(b.email || '').trim().toLowerCase();
  if (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) return res.status(400).json({ ok: false, error: 'email' });
  const domain = email.split('@')[1];
  if (!b.emailChecked) {
    const s = suggestDomain(domain);
    if (s) return res.status(200).json({ ok: false, error: 'typo', suggestion: email.split('@')[0] + '@' + s });
  }
  if (!(await domainAcceptsMail(domain))) return res.status(400).json({ ok: false, error: 'email' });

  // Date: checked here as well as on the page
  const date = String(b.date || '');
  let status = 'nodate';
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    if (date < todayLondon()) return res.status(400).json({ ok: false, error: 'past' });
    status = UNAVAILABLE.some(r => date >= r[0] && date <= r[1]) ? 'unavailable' : 'free';
  }

  const pkg = ['Standard', 'Premium'].includes(b.package) ? b.package : '';
  const msg = buildEmail({ name, status, date, pkg });

  if (!process.env.RESEND_API_KEY) return res.status(200).json({ ok: true, status, emailed: false, note: 'no key' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (tooMany(ip)) return res.status(200).json({ ok: true, status, emailed: false, note: 'limit' }); // their enquiry still reaches you via Formspree
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: FROM, to: [email], reply_to: REPLY_TO, subject: msg.subject, html: msg.html, text: msg.text }),
    });
    if (!r.ok) {
      console.error('Resend error', r.status, await r.text());
      return res.status(200).json({ ok: true, status, emailed: false });
    }
    return res.status(200).json({ ok: true, status, emailed: true });
  } catch (e) {
    console.error('Resend failed', e);
    return res.status(200).json({ ok: true, status, emailed: false });
  }
}

export { buildEmail, suggestDomain }; // for testing
