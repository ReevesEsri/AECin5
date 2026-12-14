(() => {
  'use strict';
  const DATA_URL = 'data/catalog.json';
  const qs = new URLSearchParams(window.location.search);
  const initialId = qs.get('season') || '4';
  const embed = qs.get('embed') === '1';
  const el = (id) => document.getElementById(id);
  const state = { seasons: [], active: initialId, search: '' };
  if (embed) document.body.classList.add('embed-mode');

  function element(tag, attrs = {}, text) {
    const node = document.createElement(tag);
    Object.entries(attrs).forEach(([key, value]) => {
      if (key === 'className') node.className = value;
      else if (key === 'dataset') Object.entries(value).forEach(([k, v]) => { node.dataset[k] = v; });
      else node.setAttribute(key, value);
    });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function safeUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' ? url.toString() : null;
    } catch { return null; }
  }
  function safeVideoUrl(value, id) {
    const url = safeUrl(value);
    if (url && new URL(url).hostname === 'mediaspace.esri.com') return url;
    return `https://mediaspace.esri.com/media/t/${encodeURIComponent(id)}`;
  }
  function season() { return state.seasons.find((s) => String(s.id) === state.active); }

  function showModal(video) {
    const dialog = el('video-dialog');
    el('dialog-title').textContent = video.title;
    el('dialog-frame').title = `Play ${video.title}`;
    el('dialog-frame').src = `https://mediaspace.esri.com/embed/secure/iframe/entryId/${encodeURIComponent(video.id)}`;
    el('dialog-source').href = safeVideoUrl(video.url, video.id);
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
  function videoCard(video, index, current) {
    const card = element('article', { className: 'video-card' });
    const openButton = element('button', { type: 'button', className: 'thumb-link', 'aria-label': `Play ${video.title}` });
    const thumb = safeUrl(video.thumbnail);
    if (thumb) {
      const img = element('img', { src: thumb, alt: '', loading: 'lazy', decoding: 'async' });
      img.addEventListener('error', () => {
        img.remove();
        openButton.prepend(thumbFallback(video));
      }, { once: true });
      openButton.append(img);
    } else openButton.append(thumbFallback(video));
    openButton.append(element('span', { className: 'episode-tag' }, video.episode || `EPISODE ${String(index+1).padStart(2,'0')}`));
    const play = element('span', { className: 'play-icon', 'aria-hidden': 'true' });
    play.innerHTML = '<svg width="19" height="21" viewBox="0 0 19 21" fill="currentColor" aria-hidden="true"><path d="M1.5 1.2a1.4 1.4 0 0 1 1.5.1l14 8.2a1.2 1.2 0 0 1 0 2l-14 8.2a1.4 1.4 0 0 1-2.1-1.2V2.4a1.4 1.4 0 0 1 .6-1.2Z"/></svg>';
    openButton.append(play);
    openButton.addEventListener('click', () => showModal(video));
    const content = element('div', { className: 'card-body' });
    content.append(element('p', { className: 'card-category' }, 'GIS FOR AEC IN 5 MIN'));
    content.append(element('h3', { className: 'card-title' }, video.title));
    content.append(element('p', { className: 'card-description' }, video.description || 'Watch this episode on Esri MediaSpace.'));
    const bottom = element('div', { className: 'card-bottom' });
    const watch = element('button', { className: 'watch-link', type: 'button' }, 'Watch episode  ↗');
    watch.addEventListener('click', () => showModal(video));
    bottom.append(watch); content.append(bottom); card.append(openButton, content);
    return card;
  }
  function thumbFallback(video) {
    const fallback = element('div', { className: 'thumb-fallback', 'aria-hidden': 'true' });
    const monogram = element('span', { className: 'thumb-monogram' });
    monogram.append(document.createTextNode('AEC '), element('span', {}, '/ 5'));
    fallback.append(monogram);
    const label = element('span', { className: 'thumb-title' }, video.title);
    fallback.append(label);
    return fallback;
  }
  function render() {
    const current = season();
    if (!current) return;
    document.documentElement.style.setProperty('--accent', current.accent || '#2dd4bf');
    document.title = `${current.label}${current.year ? ` (${current.year})` : ''} | GIS for AEC in 5 min`;
    el('section-title').replaceChildren(document.createTextNode(current.label + ' '));
    if (current.year) el('section-title').append(element('span', { className: 'year-marker' }, String(current.year)));
    const videos = Array.isArray(current.videos) ? current.videos : [];
    const searchText = state.search.toLowerCase().trim();
    const filtered = videos.filter((v) => `${v.title} ${v.description} ${v.episode}`.toLowerCase().includes(searchText));
    el('episode-count').textContent = String(filtered.length).padStart(2, '0');
    const isPreview = current.source !== 'kaltura-api';
    const freshness = current.synced_at ? `Metadata updated ${new Date(current.synced_at).toLocaleDateString()}.` : '';
    el('section-subtitle').textContent = isPreview ? 'Curated episode preview · Complete catalog available after playlist sync.' : `${videos.length} videos from the connected Esri MediaSpace playlist. ${freshness}`;
    const banner = el('status-banner');
    banner.hidden = !isPreview;
    if (isPreview) banner.textContent = 'Preview mode: these are individually identified episodes, not the complete playlist. Connect the Kaltura API to load all videos and their official thumbnails automatically.';
    const link = safeUrl(current.playlist_url);
    el('playlist-link').href = link && new URL(link).hostname === 'mediaspace.esri.com' ? link : 'https://mediaspace.esri.com';
    const grid = el('video-grid'); grid.replaceChildren();
    const fragment = document.createDocumentFragment();
    filtered.forEach((v, i) => fragment.append(videoCard(v, i, current)));
    grid.append(fragment);
    el('empty-state').hidden = filtered.length !== 0;
    const nav = el('season-nav'); nav.replaceChildren();
    const embedNav = el('embed-nav');
    embedNav.replaceChildren();
    if (embed) {
      embedNav.hidden = false;
      const allLink = element('a', { href: './all-seasons.html?embed=1' }, 'All Seasons');
      embedNav.append(allLink);
      state.seasons.forEach((s) => {
        const link = element('a', { href: `./index.html?season=${encodeURIComponent(String(s.id))}&embed=1` }, s.label);
        if (String(s.id) === state.active) link.setAttribute('aria-current', 'page');
        embedNav.append(link);
      });
    }
    // One visible All Seasons tab next to the original season tabs.
    const allTab = element('a', { className: 'season-tab', href: embed ? './all-seasons.html?embed=1' : './all-seasons.html' }, 'All Seasons');
    nav.append(allTab);
    state.seasons.forEach((s) => {
      const tab = element('button', { type: 'button', className: 'season-tab' });
      tab.append(document.createTextNode(s.label));
      if (s.year) tab.append(element('span', { className: 'tab-year' }, s.year));
      if (String(s.id) === state.active) tab.setAttribute('aria-current', 'page');
      tab.addEventListener('click', () => {
        state.active = String(s.id); state.search = ''; el('search').value = '';
        const url = new URL(window.location.href); url.searchParams.set('season', state.active);
        history.replaceState(null, '', url);
        render();
      });
      nav.append(tab);
    });
  }
  function initDialog() {
    const dlg = element('dialog', { className: 'video-dialog', id: 'video-dialog', 'aria-labelledby': 'dialog-title' });
    dlg.innerHTML = `<div class="dialog-heading"><div><span class="dialog-overline">NOW PLAYING</span><h2 id="dialog-title"></h2></div><button type="button" id="dialog-close" class="dialog-close" aria-label="Close video">×</button></div><div class="player-box"><iframe id="dialog-frame" title="Video player" referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen loading="eager"></iframe></div><div class="dialog-footer"><span>If playback is restricted, use the original video link.</span><a id="dialog-source" target="_blank" rel="noopener noreferrer" href="#">Open on Esri MediaSpace ↗</a></div>`;
    document.body.append(dlg);
    dlg.addEventListener('close', () => { el('dialog-frame').removeAttribute('src'); });
    el('dialog-close').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }
  async function init() {
    initDialog();
    el('search').addEventListener('input', (e) => { state.search = e.target.value; render(); });
    try {
      const res = await fetch(DATA_URL, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (!Array.isArray(data.seasons) || !data.seasons.length) throw new Error('Unexpected catalog format');
      state.seasons = data.seasons;
      if (!season()) {
        // An unavailable season must not show another season under the wrong URL.
        const next = new URL('./all-seasons.html', location.href);
        if (embed) next.searchParams.set('embed', '1');
        location.replace(next.href);
        return;
      }
      render();
    } catch (err) {
      const message = el('status-banner'); message.hidden = false;
      message.textContent = 'Could not load the video catalog. Please refresh or contact the site owner. ' + err.message;
      el('section-subtitle').textContent = 'Data temporarily unavailable.';
    }
  }
  init();
})();
