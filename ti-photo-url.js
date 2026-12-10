/* Tiny Invites: show party photos through Cloudinary's automatic resize + format.
   Adds  f_auto,q_auto,w_1200,c_limit  right after /image/upload/ in Cloudinary delivery URLs, so
   10 MB iPhone photos are served small, and HEIC photos are delivered as JPG/WebP/AVIF that every
   browser (Chrome, Edge, Firefox) can show. Only the displayed link changes; the stored URL is untouched.
   Leaves alone: non-Cloudinary URLs, URLs that already have a transformation, signed delivery URLs. */
(function (root) {
  var TRANSFORM = 'f_auto,q_auto,w_1200,c_limit';
  // A Cloudinary transformation segment: comma-separated  key_value  parts, e.g. "c_fill,w_300" or "t_named".
  var TRANSFORM_SEG = /^[a-z]{1,3}_[^\/]+(,[a-z]{1,3}_[^\/]+)*$/;
  var VERSION_SEG   = /^v\d+$/;
  var SIGNED_SEG    = /^s--[A-Za-z0-9_-]+--$/;

  function tiPhotoUrl(url) {
    if (typeof url !== 'string' || !url) return url;
    var m = url.match(/^(https?:\/\/res\.cloudinary\.com\/[^\/]+\/image\/upload\/)(.+)$/i);
    if (!m) return url;
    var segs = m[2].split('/');
    if (SIGNED_SEG.test(segs[0])) return url;                       // signed delivery URL: don't touch
    var first = segs[0];
    if (TRANSFORM_SEG.test(first) && !VERSION_SEG.test(first)) return url;   // already transformed
    // Tested on Cloudinary (demo cloud, Dec 2026): with f_auto, a URL ending in .heic is still delivered as
    // HEIC to clients that send "Accept: */*" (some email apps, link previews), which Chrome/Edge/Firefox can't show.
    // Changing only the extension to .jpg makes that fallback a JPG, while f_auto still serves AVIF/WebP to browsers.
    var rest = m[2].replace(/\.(heic|heif)(?=$|[?#])/i, '.jpg');
    return m[1] + TRANSFORM + '/' + rest;
  }

  root.tiPhotoUrl = tiPhotoUrl;
  if (typeof module !== 'undefined' && module.exports) module.exports = tiPhotoUrl;
})(typeof window !== 'undefined' ? window : globalThis);
