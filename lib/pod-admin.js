// lib/pod-admin.js
//
// "Host mode" for the Selfie Pod online gallery (pod.html?g=<tag>&c=<cloud>).
// Lets Aneta upload photos/GIFs into an event gallery and delete unwanted photos from it,
// from any browser, protected by a PIN that only the server knows.
//
// Reached as POST /api/pod-admin through the rewrite in vercel.json
// (-> /api/party?action=pod-admin), so it adds no new Vercel serverless function.
//
// Body (JSON): { action: "verify" | "sign-upload" | "delete", pin, tag?, public_ids? }
// The PIN can also be sent in the X-Pod-Pin header.
//
// Environment variables (Vercel -> Settings -> Environment Variables):
//   POD_ADMIN_PIN              required: the Host PIN (use 6+ digits or a passphrase)
//   CLOUDINARY_CLOUD_NAME      required, e.g. dlkwbg59c
//   CLOUDINARY_API_KEY         required
//   CLOUDINARY_API_SECRET      required (never sent to the browser)
//
// Protection:
//   - same-site Origin/Referer check (tinyinvites.org, www, photos., localhost, Vercel previews)
//   - wrong PINs are limited to 10 per IP per 10 minutes (Upstash); correct PINs are not counted
//   - the PIN is compared in constant time (timingSafeEqual on SHA-256 hashes)

import { createHash, timingSafeEqual } from 'crypto';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis }     from '@upstash/redis';
import { signParams, isAllowedOrigin } from './cloudinary-sign.js';

const POD_FOLDER      = 'selfie-pod';
const ALLOWED_FORMATS = 'jpg,jpeg,png,webp,heic,heif,gif';
const TAG_RE          = /^[a-zA-Z0-9_-]{1,80}$/;
// Cloudinary public IDs: letters, digits, _ - . / (folders). No ".." and no leading "/".
const PUBLIC_ID_RE    = /^[a-zA-Z0-9_\-./]{1,255}$/;
const MAX_DELETE      = 50;
const FAIL_LIMIT      = 10;
const FAIL_WINDOW     = '10 m';

// ── Failed-PIN limiter (separate bucket from the other rate limits) ─────────
const redisUrl   = process.env.UPSTASH_REDIS_REST_URL;
const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN;
const redis      = (redisUrl && redisToken) ? new Redis({ url: redisUrl, token: redisToken }) : null;
const failLimiter = redis ? new Ratelimit({
  redis,
  limiter:   Ratelimit.slidingWindow(FAIL_LIMIT, FAIL_WINDOW),
  analytics: false,
  prefix:    'rl:pod-admin-pin',
}) : null;
let warned = false;

function clientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.headers?.['x-real-ip'] || req.socket?.remoteAddress || 'unknown';
}

// Is this IP already blocked after too many wrong PINs? (Does not count this request.)
async function isBlocked(ip) {
  if (!failLimiter) {
    if (!warned) { warned = true; console.warn('[pod-admin] UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN not set: wrong-PIN rate limiting is DISABLED'); }
    return { blocked: false };
  }
  try {
    const r = await failLimiter.getRemaining(ip);
    if (r.remaining <= 0) return { blocked: true, retryAfter: Math.max(1, Math.ceil((r.reset - Date.now()) / 1000)) };
  } catch (err) {
    console.error('[pod-admin] rate-limit check failed:', err.message);
  }
  return { blocked: false };
}

async function countFailure(ip) {
  if (!failLimiter) return;
  try { await failLimiter.limit(ip); } catch (err) { console.error('[pod-admin] rate-limit write failed:', err.message); }
}

// ── PIN check (constant time) ───────────────────────────────────────────────
export function pinMatches(given, expected) {
  const a = createHash('sha256').update(String(given ?? '')).digest();
  const b = createHash('sha256').update(String(expected ?? '')).digest();
  return timingSafeEqual(a, b);
}

function readBody(req) {
  if (typeof req.body === 'string') { try { return JSON.parse(req.body || '{}'); } catch { return null; } }
  return req.body && typeof req.body === 'object' ? req.body : {};
}

export function validPublicId(id) {
  return typeof id === 'string' && PUBLIC_ID_RE.test(id) && !id.includes('..') && !id.startsWith('/');
}

// ── Cloudinary Admin API: delete up to 100 images by public_id, and clear the CDN copy ──
async function destroyImages(cloudName, apiKey, apiSecret, ids) {
  const qs = new URLSearchParams();
  ids.forEach(id => qs.append('public_ids[]', id));
  qs.set('invalidate', 'true');
  const r = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/resources/image/upload?${qs}`, {
    method: 'DELETE',
    headers: { Authorization: 'Basic ' + Buffer.from(`${apiKey}:${apiSecret}`).toString('base64') },
  });
  let data = {};
  try { data = await r.json(); } catch {}
  return { ok: r.ok, status: r.status, deleted: data.deleted || {}, error: data.error?.message };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ ok: false, error: 'Forbidden' });
  }

  const expectedPin = String(process.env.POD_ADMIN_PIN || '').trim();
  if (!expectedPin) {
    return res.status(503).json({ ok: false, error: 'Host mode is not configured yet (set POD_ADMIN_PIN in Vercel).' });
  }

  const body = readBody(req);
  if (body === null) return res.status(400).json({ ok: false, error: 'Bad request' });

  const ip = clientIp(req);
  const block = await isBlocked(ip);
  if (block.blocked) {
    res.setHeader('Retry-After', String(block.retryAfter));
    return res.status(429).json({ ok: false, error: 'Too many wrong PINs. Please wait a few minutes and try again.', retryAfter: block.retryAfter });
  }

  const pin = req.headers?.['x-pod-pin'] ?? body.pin;
  if ((typeof pin !== 'string' && typeof pin !== 'number') || !pinMatches(String(pin).trim(), expectedPin)) {
    await countFailure(ip);
    return res.status(401).json({ ok: false, error: 'Wrong PIN' });
  }

  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey    = (process.env.CLOUDINARY_API_KEY    || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

  // The body "action" is the Host action (verify / sign-upload / delete). The router's
  // action=pod-admin only arrives in the query string.
  const op = String(body.action || '');

  try {
    if (op === 'verify') {
      return res.status(200).json({ ok: true, cloudName: cloudName || null });
    }

    if (!cloudName || !apiKey || !apiSecret) {
      console.error('[pod-admin] CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set in Vercel');
      return res.status(500).json({ ok: false, error: 'Cloudinary is not configured on the server.' });
    }

    if (op === 'sign-upload') {
      const tag = String(body.tag || '');
      if (!TAG_RE.test(tag)) return res.status(400).json({ ok: false, error: 'Invalid gallery name' });

      const timestamp = Math.floor(Date.now() / 1000);
      const signed = { allowed_formats: ALLOWED_FORMATS, folder: POD_FOLDER, tags: tag, timestamp };
      return res.status(200).json({
        ok: true,
        cloudName,
        apiKey,
        timestamp,
        signature: signParams(signed, apiSecret),
        tags: tag,
        folder: POD_FOLDER,
        allowed_formats: ALLOWED_FORMATS,
      });
    }

    if (op === 'delete') {
      const ids = body.public_ids;
      if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_DELETE) {
        return res.status(400).json({ ok: false, error: `Choose between 1 and ${MAX_DELETE} photos to delete.` });
      }
      if (!ids.every(validPublicId)) {
        return res.status(400).json({ ok: false, error: 'Invalid photo id' });
      }
      const unique = [...new Set(ids)];
      const r = await destroyImages(cloudName, apiKey, apiSecret, unique);
      if (!r.ok) {
        console.error('[pod-admin] Cloudinary delete failed:', r.status, r.error);
        return res.status(502).json({ ok: false, error: 'Cloudinary could not delete the photos. Please try again.' });
      }
      const deleted = unique.filter(id => r.deleted[id] === 'deleted');
      const notFound = unique.filter(id => r.deleted[id] !== 'deleted');
      return res.status(200).json({ ok: true, deleted, notFound });
    }

    return res.status(400).json({ ok: false, error: 'Unknown Host action', allowed: ['verify', 'sign-upload', 'delete'] });
  } catch (err) {
    console.error('[pod-admin] error:', err);
    return res.status(500).json({ ok: false, error: 'Something went wrong. Please try again.' });
  }
}
