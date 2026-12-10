/* Tiny Invites cookie banner: Google Analytics only loads after the visitor clicks "Accept".
   Same behaviour, wording and cookie (ti_cookie_consent) as the banner on privacy.html and photos.html,
   so one choice covers every page on tinyinvites.org and photos.tinyinvites.org.
   Each page sets window.TI_GA_ID and a gated gtag() in its <head>, then loads this file with defer. */
(function () {
  var NAME = 'ti_cookie_consent', GA = window.TI_GA_ID;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') window.gtag = function () { if (window.TI_ANALYTICS_ON) window.dataLayer.push(arguments); };
  var box = document.getElementById('ti-cc');
  if (!box) {
    var css = document.createElement('style');
    css.textContent =
      '.ti-cc{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2147483000;box-sizing:border-box;width:calc(100% - 32px);max-width:640px;display:flex;align-items:center;gap:18px;padding:16px 18px;background:#fffaf3;color:#5d503d;border:1px solid #e6d9bd;border-radius:14px;box-shadow:0 14px 40px rgba(42,34,24,.22);font:400 14px/1.55 "DM Sans",system-ui,-apple-system,sans-serif;text-align:left}' +
      '.ti-cc[hidden]{display:none}.ti-cc-text{margin:0;flex:1;font-size:14px;line-height:1.55;color:#5d503d}.ti-cc-text strong{color:#2a2218;font-weight:600}' +
      '.ti-cc-text a{color:#7d6643;text-decoration:underline;text-underline-offset:2px}.ti-cc-btns{display:flex;gap:8px;flex-shrink:0}' +
      '.ti-cc-btn{min-width:96px;margin:0;padding:10px 18px;border:1.5px solid #2a2218;border-radius:999px;background:#2a2218;color:#fffaf3;font:600 14px/1.2 "DM Sans",system-ui,-apple-system,sans-serif;letter-spacing:.01em;cursor:pointer}' +
      '.ti-cc-btn:hover{background:#5d503d;border-color:#5d503d}.ti-cc-btn:focus-visible{outline:2px solid #a98d62;outline-offset:2px}' +
      '@media (max-width:600px){.ti-cc{flex-direction:column;align-items:stretch;gap:12px;bottom:12px;width:calc(100% - 24px);padding:16px}.ti-cc-btn{flex:1}}';
    document.head.appendChild(css);
    box = document.createElement('div');
    box.id = 'ti-cc'; box.className = 'ti-cc'; box.setAttribute('role', 'region'); box.setAttribute('aria-label', 'Cookie choice'); box.hidden = true;
    box.innerHTML = '<p class="ti-cc-text"><strong>Cookies.</strong> We\'d like to use Google Analytics cookies to see how people use Tiny Invites, so we can improve it. They\'re optional, and we won\'t set them unless you accept. <a href="https://tinyinvites.org/privacy.html#cookies">More about cookies</a></p>' +
      '<div class="ti-cc-btns"><button type="button" class="ti-cc-btn" data-ti-cc="granted">Accept</button><button type="button" class="ti-cc-btn" data-ti-cc="denied">Reject</button></div>';
    document.body.appendChild(box);
  }
  var onSite = /(^|\.)tinyinvites\.org$/.test(location.hostname);
  function read() {
    var m = document.cookie.match(/(?:^|;\s*)ti_cookie_consent=(granted|denied)/);
    if (m) return m[1];
    try { return localStorage.getItem(NAME); } catch (e) { return null; }
  }
  function save(v) {
    document.cookie = NAME + '=' + v + '; path=/; max-age=31536000; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '') + (onSite ? '; domain=.tinyinvites.org' : '');
    try { localStorage.setItem(NAME, v); } catch (e) {}
  }
  function start() {
    if (!GA || window.TI_ANALYTICS_ON) return;
    window['ga-disable-' + GA] = false;
    window.TI_ANALYTICS_ON = true;
    var s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA;
    document.head.appendChild(s);
    window.gtag('js', new Date());
    window.gtag('config', GA);
  }
  function stop() {
    if (GA) window['ga-disable-' + GA] = true;
    window.TI_ANALYTICS_ON = false;
    document.cookie.split(';').forEach(function (c) {
      var n = c.split('=')[0].trim();
      if (/^(_ga|_gid|_gat)/.test(n)) {
        ['', '; domain=' + location.hostname, '; domain=.tinyinvites.org'].forEach(function (d) { document.cookie = n + '=; path=/; max-age=0' + d; });
      }
    });
  }
  function choose(v) { save(v); box.hidden = true; if (v === 'granted') start(); else stop(); }
  box.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-ti-cc]'); if (b) choose(b.getAttribute('data-ti-cc')); });
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('[data-ti-cookie-settings]'); if (!a) return;
    e.preventDefault(); box.hidden = false; var first = box.querySelector('button'); if (first) first.focus();
  });
  var v = read();
  if (v === 'granted') start(); else if (v !== 'denied') box.hidden = false;
})();
