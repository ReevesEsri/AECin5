/** Standalone fifth gallery. Reads the site's existing data/catalog.json; never changes it. */
const PLACEHOLDER = 'AEC / 5';
const SAFE_ID = /^[a-zA-Z0-9_-]+$/;
const MEDIA_HOST = 'https://mediaspace.esri.com';

export function collectEpisodes(catalog) {
  const seasons = Array.isArray(catalog?.seasons) ? catalog.seasons : [];
  const entries = [];
  const seen = new Set();
  for (const season of seasons) {
    const seasonId = String(season.id ?? '').trim();
    const seasonLabel = String(season.label ?? (seasonId ? `Season ${seasonId}` : 'Season')).trim();
    const videos = Array.isArray(season.videos) ? season.videos : [];
    for (const video of videos) {
      if (!video || !video.title) continue;
      const id = String(video.id ?? '').trim();
      const url = safeUrl(video.url);
      // Preserve cross-season entries when genuinely assigned to different seasons.
      const key = `${seasonId}|${id || url || video.title}`;
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({
        id,
        title: String(video.title),
        description: String(video.description ?? ''),
        episode: String(video.episode ?? ''),
        thumbnail: safeUrl(video.thumbnail ?? video.thumbnailUrl),
        url,
        embedUrl: safeUrl(video.embed_url ?? video.embedUrl),
        seasonId,
        seasonLabel,
        year: season.year ? String(season.year) : '',
        playlistUrl: safeUrl(season.playlist_url),
      });
    }
  }
  return entries;
}

export function filterEpisodes(episodes, search = '', seasonId = 'all') {
  const words = String(search).toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return episodes.filter(video => {
    if (seasonId !== 'all' && video.seasonId !== seasonId) return false;
    const indexed = [video.title, video.description, video.episode, video.seasonLabel, video.year]
      .join(' ').toLocaleLowerCase();
    return words.every(word => indexed.includes(word));
  });
}

export function safeUrl(input) {
  if (!input || typeof input !== 'string') return '';
  try {
    const uri = new URL(input, MEDIA_HOST);
    return ['http:', 'https:'].includes(uri.protocol) ? uri.href : '';
  } catch { return ''; }
}

export function mediaEmbedUrl(video) {
  if (video.embedUrl) return video.embedUrl;
  if (!SAFE_ID.test(video.id)) return '';
  return `${MEDIA_HOST}/embed/secure/iframe/entryId/${encodeURIComponent(video.id)}`;
}

const $ = id => document.getElementById(id);
let allEpisodes = [];
let seasons = [];
let activePlayback = null;

function make(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function renderCard(video) {
  const card = make('article', 'card');
  const image = make('div', 'card-image');
  const ep = make('span', 'episode', video.episode || video.seasonLabel);
  image.append(ep);
  const badge = make('span', 'season-badge', video.seasonLabel);
  image.append(badge);
  const cover = video.thumbnail;
  if (cover) {
    const img = make('img', 'thumbnail');
    img.src = cover;
    img.alt = '';
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => {
      img.remove();
      const graphic = make('span', 'graphic', PLACEHOLDER);
      image.insertBefore(graphic, badge);
    }, { once: true });
    image.insertBefore(img, badge);
  } else {
    const graphic = make('span', 'graphic', PLACEHOLDER);
    image.insertBefore(graphic, badge);
  }
  const play = make('button', 'play', '▶');
  play.type = 'button';
  play.setAttribute('aria-label', `Watch ${video.title} (${video.seasonLabel})`);
  play.addEventListener('click', () => openPlayer(video));
  image.append(play);
  const body = make('div', 'card-body');
  body.append(make('p', 'eyebrow', 'GIS FOR AEC IN 5 MIN'));
  body.append(make('h3', '', video.title));
  if (video.description) body.append(make('p', 'description', video.description));
  const watch = make('button', 'watch', 'Watch episode ↗');
  watch.type = 'button';
  watch.addEventListener('click', () => openPlayer(video));
  body.append(watch);
  card.append(image, body);
  return card;
}

function update() {
  const matches = filterEpisodes(allEpisodes, $('search').value, $('season-filter').value);
  const grid = $('video-grid');
  grid.replaceChildren(...matches.map(renderCard));
  $('episode-count').textContent = String(matches.length);
  $('episode-count-label').textContent = `OF ${allEpisodes.length} EPISODES`;
  $('status').textContent = matches.length
    ? `${matches.length} episode${matches.length === 1 ? '' : 's'} shown.`
    : 'No episodes match this search. Try different words or select all seasons.';
  $('status').classList.toggle('empty', matches.length === 0);
}

function openPlayer(video) {
  const embed = mediaEmbedUrl(video);
  const original = $('player-original');
  original.href = video.url || video.playlistUrl || MEDIA_HOST;
  $('player-title').textContent = `${video.seasonLabel} · ${video.title}`;
  const frame = $('player-frame');
  frame.replaceChildren();
  if (embed) {
    const iframe = make('iframe');
    iframe.src = embed;
    iframe.title = video.title;
    iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    frame.append(iframe);
  } else {
    const info = make('p', 'frame-fallback', 'Inline playback is unavailable for this episode. Open the original video instead.');
    frame.append(info);
  }
  activePlayback = document.activeElement;
  const dialog = $('player');
  if (!dialog.open) dialog.showModal();
}

function closePlayer() {
  const dialog = $('player');
  if (dialog.open) dialog.close();
}

async function start() {
  const params = new URLSearchParams(location.search);
  const embedded = params.get('embed') === '1';
  if (embedded) {
    document.body.classList.add('embedded');
    const nav = $('embed-nav');
    nav.hidden = false;
  }
  $('search').addEventListener('input', update);
  $('season-filter').addEventListener('change', update);
  $('clear').addEventListener('click', () => {
    $('search').value = '';
    $('season-filter').value = 'all';
    update();
    $('search').focus();
  });
  $('close-player').addEventListener('click', closePlayer);
  $('player').addEventListener('close', () => {
    $('player-frame').replaceChildren(); // Stop video/audio when closing.
    if (activePlayback?.isConnected) activePlayback.focus();
  });
  $('player').addEventListener('click', event => {
    if (event.target === $('player')) closePlayer();
  });
  try {
    const resp = await fetch('./data/catalog.json', { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const catalog = await resp.json();
    allEpisodes = collectEpisodes(catalog);
    seasons = Array.isArray(catalog.seasons) ? catalog.seasons : [];
    // Use the catalog as the source of truth, so future seasons gain navigation.
    if (!embedded) {
      const nav = $('season-nav');
      nav.replaceChildren();
      const allLink = make('a', '', 'All Seasons');
      allLink.href = './all-seasons.html';
      allLink.setAttribute('aria-current', 'page');
      nav.append(allLink);
      for (const item of seasons) {
        if (!item || !item.id) continue;
        const link = make('a', '', item.label || `Season ${item.id}`);
        link.href = `./index.html?season=${encodeURIComponent(String(item.id))}`;
        nav.append(link);
      }
    }
    if (embedded) {
      const nav = $('embed-nav');
      nav.replaceChildren();
      const allLink = make('a', '', 'All Seasons');
      allLink.href = './all-seasons.html?embed=1';
      allLink.setAttribute('aria-current', 'page');
      nav.append(allLink);
      for (const item of seasons) {
        if (!item || !item.id) continue;
        const link = make('a', '', item.label || `Season ${item.id}`);
        link.href = `./index.html?season=${encodeURIComponent(String(item.id))}&embed=1`;
        nav.append(link);
      }
    }
    for (const season of seasons) {
      if (!season || !season.id) continue;
      const opt = document.createElement('option');
      opt.value = String(season.id);
      opt.textContent = season.label || `Season ${season.id}`;
      $('season-filter').append(opt);
    }
    if (seasons.some(season => String(season.source).toLowerCase() === 'preview')) {
      const notice = $('catalog-notice');
      notice.hidden = false;
      notice.textContent = 'This gallery shows the episodes currently listed in the site catalog. Complete playlist membership has not been independently verified.';
    }
    update();
  } catch (err) {
    $('status').classList.add('error');
    $('status').textContent = `Could not load data/catalog.json (${err.message}). The four existing galleries are unchanged.`;
    $('episode-count').textContent = '—';
  }
}

if (typeof document !== 'undefined') start();
