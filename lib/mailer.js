// Added: 2026-12-27
// lib/mailer.js
//
// The one place emails leave from.
//
// When Resend refuses an email (a bad address, the daily limit, too many at
// once) it doesn't throw an error: it hands back { error } and carries on.
// Nothing was reading that, so a refused email looked exactly like a sent one.
// Here a refusal becomes a real error, so the retries, the "couldn't send"
// messages and the failure counts in the admin emails all work.

import { Resend } from 'resend';

const client = new Resend(process.env.RESEND_API_KEY);

// Problems that usually clear by themselves, so one more try is worth it.
const TEMPORARY = new Set(['rate_limit_exceeded', 'application_error', 'internal_server_error']);

async function trySend(message) {
  const result = await client.emails.send(message);
  if (result?.error) {
    const err = new Error(result.error.message || 'The email service refused this email');
    err.name = result.error.name || 'email_refused';
    // true = trying again won't help (bad address, daily limit reached)
    err.permanent = !TEMPORARY.has(err.name);
    throw err;
  }
  return result;
}

export const resend = {
  emails: {
    async send(message) {
      try {
        return await trySend(message);
      } catch (err) {
        if (err.permanent !== false) throw err;
        await new Promise(r => setTimeout(r, 1200));
        return trySend(message);
      }
    },
  },
};
