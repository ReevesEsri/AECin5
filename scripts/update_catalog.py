#!/usr/bin/env python3
"""Update four season galleries from Esri's Kaltura playlist API.

Requirements: KALTURA_PARTNER_ID (public account ID) and public playlist access.
If the Esri account restricts API access, an authorized read-only Kaltura
session can be supplied using KALTURA_KS in GitHub Actions secrets.
"""
import datetime as dt
import json
import logging
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / 'config.json'
OUTPUT = ROOT / 'data/catalog.json'
USER_AGENT = 'GIS-for-AEC-StoryMap-Catalog/1.0 (+github-actions)'
LOG = logging.getLogger('catalog')


def request_json(base_url, service, action, params):
    """Post a Kaltura API call. Never log a session token or secret."""
    url = f"{base_url.rstrip('/')}/service/{service}/action/{action}"
    body = urllib.parse.urlencode({**params, 'format': 1}).encode('utf-8')
    req = urllib.request.Request(url, data=body, headers={
        'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT
    }, method='POST')
    with urllib.request.urlopen(req, timeout=40) as response:
        payload = json.load(response)
    if not isinstance(payload, (list, dict)):
        raise RuntimeError(f'{service}.{action} returned an invalid response')
    if isinstance(payload, dict) and (payload.get('objectType') == 'KalturaAPIException' or payload.get('code') and payload.get('message')):
        raise RuntimeError(f'{service}.{action} failed: {payload.get("code", "error")}: {payload.get("message", "")[:200]}')
    return payload


def parse_playlist_id(playlist_url):
    parsed = urllib.parse.urlparse(playlist_url)
    if parsed.scheme != 'https' or parsed.hostname != 'mediaspace.esri.com':
        raise ValueError('Playlist URL must belong to Esri MediaSpace over HTTPS')
    match = re.fullmatch(r'/playlist/dedicated/\d+/(1_[a-z0-9]+)(?:/1_[a-z0-9]+)?/?', parsed.path)
    if not match:
        raise ValueError('Unrecognized MediaSpace playlist URL')
    return match.group(1)


def api_entries(payload):
    """playlist.execute commonly returns an entry array; tolerate list wrappers."""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ('objects', 'result', 'entries'):
            val = payload.get(key)
            if isinstance(val, list):
                return val
            if isinstance(val, dict):
                for inner in ('objects', 'entries'):
                    if isinstance(val.get(inner), list):
                        return val[inner]
    raise RuntimeError('Playlist API returned no recognizable entry list')


def normalize_entry(item):
    if not isinstance(item, dict):
        return None
    entry_id = item.get('id') or item.get('entryId')
    if not isinstance(entry_id, str) or not re.fullmatch(r'1_[a-zA-Z0-9]+', entry_id):
        return None
    title = item.get('name') or item.get('title') or f'Video {entry_id}'
    raw_description = item.get('description') or item.get('shortDescription') or ''
    # Preserve plain text, not Kaltura-supplied HTML markup.
    description = re.sub(r'<[^>]+>', ' ', str(raw_description))
    description = re.sub(r'\s+', ' ', description).strip()
    thumb = str(item.get('thumbnailUrl') or '')
    if thumb and not thumb.startswith('https://'):
        thumb = ''
    episode = re.search(r'\bS\s*(\d+)\s*E\s*0*(\d+)\b', str(title), re.I)
    ep_text = f'S{episode.group(1)}E{int(episode.group(2)):02d}' if episode else ''
    short_title = re.sub(r'^GIS\s+for\s+AEC\s+in\s+5\s+min\s+S\d+E\d+\s*[-–:]\s*', '', str(title), flags=re.I)
    return {'id': entry_id, 'title': short_title.strip() or str(title),
            'description': description, 'episode': ep_text,
            'thumbnail': thumb, 'url': f'https://mediaspace.esri.com/media/t/{entry_id}'}


def episode_sort(v):
    match = re.fullmatch(r'S\d+E(\d+)', v.get('episode') or '')
    return (int(match.group(1)) if match else 9999, v['title'].lower())


def sync(config, previous, partner_id, session=None):
    base = config.get('api_base_url') or 'https://www.kaltura.com/api_v3'
    # A pre-provisioned KS may be required if the account disables anonymous API access.
    if not session:
        token_payload = request_json(base, 'session', 'startWidgetSession', {'widgetId': f'_{partner_id}', 'expiry': 3600})
        session = token_payload.get('result') if isinstance(token_payload, dict) else token_payload
        if not isinstance(session, str) or not session:
            raise RuntimeError('Could not obtain an anonymous Kaltura session; use a read-only KALTURA_KS secret')
    old = {str(s['id']): s for s in previous.get('seasons', [])}
    seasons = []
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat().replace('+00:00', 'Z')
    failures = []
    for season in config['seasons']:
        season_id = str(season['id'])
        entry = {**season}
        try:
            playlist_id = parse_playlist_id(season['playlist_url'])
            payload = request_json(base, 'playlist', 'execute', {'id': playlist_id, 'ks': session, 'detailed': '1'})
            items = api_entries(payload)
            # Prevent accidental publication of an empty list after a failed/limited API response.
            videos = [v for v in (normalize_entry(x) for x in items) if v]
            videos = list({v['id']: v for v in videos}.values())
            if not videos:
                raise RuntimeError('No playable entries returned (preserving last good catalog)')
            videos.sort(key=episode_sort)
            entry.update({'videos': videos, 'source': 'kaltura-api', 'synced_at': now})
            LOG.info('%s: synced %d videos', season['label'], len(videos))
        except (RuntimeError, ValueError, urllib.error.URLError) as exc:
            failures.append(season['label'])
            LOG.error('%s: %s', season['label'], exc)
            if season_id in old:
                entry.update({key: old[season_id].get(key) for key in ('videos', 'source', 'synced_at')})
            else:
                entry.update({'videos': [], 'source': 'unavailable', 'synced_at': None})
        seasons.append(entry)
    if len(failures) == len(seasons):
        raise RuntimeError('All four playlist fetches failed; no changes were saved')
    return {'schema': 1, 'collection_title': config['collection_title'], 'seasons': seasons}, failures


def main():
    logging.basicConfig(level=logging.INFO, format='%(levelname)s: %(message)s')
    config = json.loads(CONFIG.read_text(encoding='utf-8'))
    previous = json.loads(OUTPUT.read_text(encoding='utf-8')) if OUTPUT.exists() else {}
    partner_id = os.environ.get('KALTURA_PARTNER_ID') or config.get('kaltura_partner_id')
    if not partner_id or not str(partner_id).isdigit():
        LOG.error('KALTURA_PARTNER_ID not configured; cannot use Kaltura playlist API. Existing catalog retained.')
        return 2
    try:
        result, failures = sync(config, previous, str(partner_id), os.environ.get('KALTURA_KS'))
    except (RuntimeError, urllib.error.URLError, ValueError) as exc:
        LOG.error('Catalog sync failed: %s', exc)
        return 1
    serialized = json.dumps(result, indent=2, ensure_ascii=False) + '\n'
    OUTPUT.write_text(serialized, encoding='utf-8')
    if failures:
        LOG.warning('Previous data retained for: %s', ', '.join(failures))
    LOG.info('Wrote %s', OUTPUT)
    return 0


if __name__ == '__main__':
    sys.exit(main())
