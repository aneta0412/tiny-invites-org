// api/cloudinary-sign.js
//
// Signs uploads of party photos from the invite creator on index.html.
// The browser asks this endpoint (POST /api/cloudinary-sign) for a signature,
// then uploads the file straight to Cloudinary with it. The API secret never
// leaves the server, and the page no longer contains an unsigned upload preset,
// so bots can't copy a preset out of the page and upload spam images.
//
// Signed parameters (Cloudinary rule: every upload parameter except file,
// cloud_name, resource_type and api_key; sorted alphabetically; joined with &;
// API secret appended; SHA-1):
//   allowed_formats, folder, timestamp   (+ upload_preset only if CLOUDINARY_UPLOAD_PRESET is set)
//
// Environment variables (Vercel -> Settings -> Environment Variables):
//   CLOUDINARY_CLOUD_NAME      required, e.g. dlkwbg59c
//   CLOUDINARY_API_KEY         required
//   CLOUDINARY_API_SECRET      required (keep secret, never put it in a page)
//   CLOUDINARY_FOLDER          optional, default "tiny-invites-uploads"
//   CLOUDINARY_UPLOAD_PRESET   optional; only set it to a SIGNED preset
//
// Rate limit: 20 signatures per IP per 10 minutes (Upstash, shared helper).
// Without the Upstash env vars the limiter is off and a warning is logged.

import { createHash }       from 'crypto';
import { enforceRateLimit } from '../lib/rate-limit.js';

const DEFAULT_FOLDER   = 'tiny-invites-uploads';
const ALLOWED_FORMATS  = 'jpg,jpeg,png,webp,heic,heif,gif';   // photos only: no SVG or video
const SITE_HOSTS       = ['tinyinvites.org', 'www.tinyinvites.org', 'photos.tinyinvites.org'];
const LOCAL_HOSTS      = ['localhost', '127.0.0.1'];

// Cloudinary signature: alphabetical name=value pairs, joined with &, secret appended, SHA-1 hex.
export function signParams(params, apiSecret) {
  const toSign = Object.keys(params)
    .filter(k => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&');
  return createHash('sha1').update(toSign + apiSecret).digest('hex');
}

// Where did the request come from? Browsers always send Origin on a POST fetch;
// fall back to Referer. Non-browser clients can fake these, so this is a first
// filter only: the real protection is the signed preset + rate limit.
export function isAllowedOrigin(req) {
  const raw = req.headers?.origin || req.headers?.referer || '';
  let host;
  try { host = new URL(raw).hostname.toLowerCase(); } catch { return false; }
  if (SITE_HOSTS.includes(host) || LOCAL_HOSTS.includes(host)) return true;
  if (host.endsWith('.vercel.app')) return true;   // Vercel preview deployments
  return false;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (await enforceRateLimit(req, res, {
    name:   'cloudinary-sign',
    limit:  20,
    window: '10 m',
  })) return;

  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey    = (process.env.CLOUDINARY_API_KEY    || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();

  if (!cloudName || !apiKey || !apiSecret) {
    console.error('[cloudinary-sign] CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set in Vercel');
    return res.status(500).json({ error: 'Photo uploads are not configured' });
  }

  try {
    const folder       = (process.env.CLOUDINARY_FOLDER || '').trim() || DEFAULT_FOLDER;
    const uploadPreset = (process.env.CLOUDINARY_UPLOAD_PRESET || '').trim() || null;
    const timestamp    = Math.floor(Date.now() / 1000);

    const signed = { allowed_formats: ALLOWED_FORMATS, folder, timestamp };
    if (uploadPreset) signed.upload_preset = uploadPreset;

    return res.status(200).json({
      cloudName,
      apiKey,
      timestamp,
      signature: signParams(signed, apiSecret),
      folder,
      uploadPreset,
      allowedFormats: ALLOWED_FORMATS,
    });
  } catch (err) {
    console.error('[cloudinary-sign] error:', err);
    return res.status(500).json({ error: 'Could not prepare the upload' });
  }
}
