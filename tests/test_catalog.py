import importlib.util
import json
import re
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('catalog_updater', ROOT / 'scripts/update_catalog.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class CatalogTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = json.loads((ROOT / 'config.json').read_text())
        cls.preview = json.loads((ROOT / 'data/catalog.json').read_text())

    def test_four_seasons_in_correct_order(self):
        self.assertEqual([x['label'] for x in self.config['seasons']], ['Season 4', 'Season 3', 'Season 2', 'Season 1'])
        self.assertEqual([x['id'] for x in self.config['seasons']], ['4','3','2','1'])
        self.assertEqual([x['year'] for x in self.config['seasons']], ['2026', None, None, None])

    def test_ids_parse_from_all_four_playlist_urls(self):
        self.assertEqual([mod.parse_playlist_id(x['playlist_url']) for x in self.config['seasons']],
                         ['1_n2jyd4hg', '1_09b2sppa', '1_d1klj76u', '1_rn8iw7pc'])
        with self.assertRaises(ValueError):
            mod.parse_playlist_id('http://evil.test/playlist/dedicated/1/1_bad')

    def test_preview_episode_ids_are_distinct_within_each_season(self):
        for s in self.preview['seasons']:
            self.assertEqual(len(set(v['id'] for v in s['videos'])), len(s['videos']))
            self.assertEqual(s['source'], 'preview')
            for v in s['videos']:
                self.assertTrue(re.fullmatch(r'1_[0-9a-z]+', v['id']))
                self.assertEqual(v['url'], 'https://mediaspace.esri.com/media/t/'+v['id'])

    def test_normalize_entry(self):
        item = {'id': '1_test123', 'name': 'GIS for AEC in 5 min S4E09 - Sample',
                'description': 'Hi <b>there</b>', 'thumbnailUrl': 'https://cdn.kaltura.com/image.jpg'}
        video = mod.normalize_entry(item)
        self.assertEqual(video['episode'], 'S4E09')
        self.assertEqual(video['title'], 'Sample')
        self.assertEqual(video['description'], 'Hi there')
        self.assertEqual(video['thumbnail'], 'https://cdn.kaltura.com/image.jpg')

    def test_fresh_api_replaces_preview_and_filters_duplicate_ids(self):
        def fake_request(base, service, action, params):
            if service == 'session':
                return {'result': 'fake-session'}
            self.assertEqual(params['ks'], 'fake-session')
            return [{'id':'1_bbbb','name':'GIS for AEC in 5 min S4E02 - Episode Two','description':'Two', 'thumbnailUrl':'https://img.test/2'},
                    {'id':'1_aaaa','name':'GIS for AEC in 5 min S4E01 - Episode One','description':'One', 'thumbnailUrl':'https://img.test/1'},
                    {'id':'1_aaaa','name':'GIS for AEC in 5 min S4E01 - Episode One','description':'One', 'thumbnailUrl':'https://img.test/1'}]
        with patch.object(mod, 'request_json', fake_request):
            output, errors = mod.sync(self.config, self.preview, '1234')
        self.assertFalse(errors)
        self.assertEqual([v['episode'] for v in output['seasons'][0]['videos']], ['S4E01','S4E02'])
        self.assertEqual([x['source'] for x in output['seasons']], ['kaltura-api']*4)

    def test_partial_failure_preserves_existing_season(self):
        def fake_request(base, service, action, params):
            if params['id'] == '1_09b2sppa':
                raise RuntimeError('Access denied')
            return [{'id': '1_abc12', 'name': 'Some new video'}]
        with patch.object(mod, 'request_json', fake_request):
            output, errors = mod.sync(self.config, self.preview, '1234', session='fake-token')
        self.assertEqual(errors, ['Season 3'])
        self.assertEqual(output['seasons'][1]['source'], 'preview')
        self.assertEqual(output['seasons'][1]['videos'], self.preview['seasons'][1]['videos'])
        self.assertEqual(output['seasons'][0]['source'], 'kaltura-api')

    def test_all_failure_prevents_overwriting_data(self):
        with patch.object(mod, 'request_json', side_effect=RuntimeError('Denied')):
            with self.assertRaisesRegex(RuntimeError, 'All four'):
                mod.sync(self.config, self.preview, '1234', session='fake-token')

if __name__ == '__main__':
    unittest.main()
