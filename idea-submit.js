/** Shared configurable public video idea invitation; never creates a link without a URL. */
(() => {
  'use strict';
  async function init() {
    const link = document.querySelector('[data-idea-link]');
    const pending = document.querySelector('[data-idea-pending]');
    if (!link || !pending) return;
    try {
      const response = await fetch('./idea-config.json', { cache: 'no-store' });
      if (!response.ok) return; // The invitation remains visible, but not clickable.
      const config = await response.json();
      const value = typeof config.survey123Url === 'string' ? config.survey123Url.trim() : '';
      if (!value) return;
      const url = new URL(value);
      if (url.protocol !== 'https:') return;
      link.href = url.href;
      link.hidden = false;
      pending.hidden = true;
    } catch {
      // Missing / malformed configuration is safe: display "coming soon".
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
