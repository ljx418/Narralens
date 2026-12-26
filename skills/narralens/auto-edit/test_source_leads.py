"""Synthetic-fixture tests for source_leads.py. No real pack, no network, no Host, no private data."""
import contextlib
import hashlib
import io
import json
import os
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import research_pack as rp
import source_leads as sl

BILI_URL = 'https://www.bilibili.com/video/BV1xx411c7mD'
YT_URL = 'https://www.youtube.com/watch?v=abcdefghijk'
OTHER_BILI_URL = 'https://www.bilibili.com/video/BV1zz411c7mD'


def make_assets():
    return [
        {'id': 'a01', 'role': '研究引用', 'platform': 'bilibili', 'author': '合成UP',
         'url': BILI_URL, 'query': '合成关键词', 'source_seconds': [320, 331],
         'rights': '待核', 'fallback': '原创示意'},
        {'id': 'a02', 'role': '画面候选', 'platform': 'youtube', 'author': None, 'url': None,
         'query': '港口 周转', 'source_seconds': None, 'rights': None, 'fallback': '实拍'},
        {'id': 'a03', 'role': '本机素材', 'platform': 'local', 'author': None, 'url': None,
         'query': None, 'source_seconds': None, 'rights': '本机试剪', 'fallback': None},
    ]


def make_brief():
    return {
        'format': rp.BRIEF_FORMAT,
        'title': '合成题目',
        'intent': {'central_question': '合成问题？', 'audience': '合成观众', 'takeaway': '合成带走',
                   'tone': '平静', 'target_duration_seconds': 90},
        'user_voice': {'positions': [{'text': '合成观点', 'conversation_evidence': '合成原话'}],
                       'experiences': [], 'keep_phrases': ['合成原句']},
        'materials': [
            {'id': 'm-001', 'text': '合成论点', 'origin': 'user', 'kind': 'opinion',
             'verification': 'unverified', 'source_urls': [], 'conversation_evidence': '合成依据'},
            {'id': 'm-002', 'text': '合成数据', 'origin': 'external', 'kind': 'fact',
             'verification': 'source_provided', 'source_urls': ['https://example.org/synthetic'],
             'conversation_evidence': None},
        ],
        'decisions': [{'text': '合成选择', 'status': 'proposed', 'conversation_evidence': None}],
        'constraints': {'must_keep': ['合成保留'], 'must_avoid': [], 'visual_preferences': [],
                        'voice_intent': None},
        'draft': {'outline': [{'heading': '第一章', 'point': '合成回答', 'material_ids': ['m-001']}],
                  'script': None},
        'open_questions': ['合成待定'],
        'coverage': {'scope': 'visible_conversation_only', 'limitations': [], 'omitted_private_details': []},
    }


def make_leads(first=None, extra=()):
    lead_one = {'id': 'L-01', 'platform': 'bilibili', 'url': BILI_URL, 'author': '合成UP',
                'title': '合成标题', 'window': [300, 400], 'duration': 1200,
                'license': 'CC BY 4.0', 'accessed': '2026-12-20', 'purpose': '研究引用',
                'attribution': '合成UP · 原网址', 'query': '合成关键词', 'asset_ids': ['a01']}
    if first:
        lead_one.update(first)
    lead_two = {'id': 'L-02', 'platform': 'youtube', 'url': YT_URL, 'author': '合成频道',
                'title': '港口周转变化', 'window': [10, 60], 'license': 'CC BY 4.0',
                'accessed': '2026-12-20', 'purpose': '画面候选', 'attribution': '合成频道',
                'query': '港口 周转'}
    return {'format': sl.CATALOG_FORMAT, 'leads': [lead_one, lead_two, *extra]}


def make_html(brief, production):
    block = lambda name, payload: (f'<script type="application/json" id="{name}">'
                                   f'{json.dumps(payload, ensure_ascii=False)}</script>')
    return ('<!doctype html><html><head><meta charset="utf-8"><title>合成包</title></head><body>'
            + block(rp.BRIEF_ID, brief) + block(rp.PRODUCTION_ID, production) + '</body></html>')


class LeadCase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='narralens-source-leads-'))
        self.addCleanup(lambda: shutil.rmtree(self.tmp, ignore_errors=True))
        if sl._denied(os.path.realpath(str(self.tmp))):
            self.skipTest('temporary directory sits inside a denied path')
        self.root = self.tmp / 'authorized'
        (self.root / 'media').mkdir(parents=True)
        (self.root / 'evidence').mkdir()
        self.media = self.root / 'media' / 'clip.mp4'
        self.media.write_bytes(b'synthetic-media-bytes')
        self.evidence = self.root / 'evidence' / 'grant.json'
        self.evidence.write_text('{"granted": true}', encoding='utf-8')
        self.sha = hashlib.sha256(self.media.read_bytes()).hexdigest()
        self.pack = self.write_json('production.json', {'revision': 1, 'assets': make_assets()})
        self.leads = self.write_json('leads.json', make_leads())
        self.grants = self.grants_file(self.grant())

    def write_json(self, name, payload):
        path = self.tmp / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(payload, ensure_ascii=False), encoding='utf-8')
        return path

    def grant(self, **overrides):
        data = {'id': 'G-01', 'url': BILI_URL, 'file': str(self.media), 'sha256': self.sha,
                'granted_by': '合成UP', 'evidence': str(self.evidence), 'scope': '本机非商业试剪',
                'status': 'granted', 'granted_at': '2026-12-20', 'expires': None}
        data.update(overrides)
        return data

    def grants_file(self, *grants):
        return self.write_json('grants.json', {'format': sl.GRANTS_FORMAT, 'grants': list(grants)})

    def build(self, **kwargs):
        kwargs.setdefault('leads_path', str(self.leads))
        kwargs.setdefault('grants_path', str(self.grants))
        kwargs.setdefault('roots', [str(self.root)])
        return sl.build(str(self.pack), **kwargs)

    def fails(self, code, **kwargs):
        with self.assertRaises(sl.LeadError) as caught:
            self.build(**kwargs)
        self.assertEqual(caught.exception.code, code, caught.exception.detail)
        return caught.exception

    def entry(self, report, asset_id):
        return next(item for item in report['assets'] if item['id'] == asset_id)

    def record(self, report, asset_id, lead_id):
        return next(item for item in self.entry(report, asset_id)['leads'] if item['lead_id'] == lead_id)

    def snapshot(self):
        return sorted(str(path.relative_to(self.tmp)) for path in self.tmp.rglob('*'))


class PlanOnly(LeadCase):
    def test_search_plan_without_catalog(self):
        report = self.build(leads_path=None, grants_path=None, roots=[])
        self.assertEqual(report['state'], 'OK')
        self.assertEqual(report['counts']['leads'], 0)
        self.assertEqual(report['counts']['candidates'], 0)
        plan = self.entry(report, 'a01')['search_plan']
        self.assertEqual([item['platform'] for item in plan], ['bilibili'])
        self.assertEqual(plan[0]['label'], 'B站')
        self.assertEqual(plan[0]['url'],
                         'https://search.bilibili.com/all?keyword=%E5%90%88%E6%88%90%E5%85%B3%E9%94%AE%E8%AF%8D')
        self.assertTrue(any('未提供 --leads' in item for item in report['warnings']))

    def test_search_plan_covers_every_platform_without_declared_one(self):
        pack = self.write_json('loose.json', [{'id': 'a10', 'query': '港口 周转'}])
        report = sl.build(str(pack))
        plan = report['assets'][0]['search_plan']
        self.assertEqual([item['platform'] for item in plan],
                         ['bilibili', 'youtube', 'wikimedia_commons', 'pexels'])
        self.assertEqual(plan[1]['url'],
                         'https://www.youtube.com/results?search_query=%E6%B8%AF%E5%8F%A3%20%E5%91%A8%E8%BD%AC')
        self.assertTrue(plan[3]['url'].endswith('/'))
        for item in plan:
            self.assertNotIn(' ', item['url'])

    def test_local_asset_is_not_an_external_lead(self):
        report = self.build(leads_path=None, grants_path=None, roots=[])
        self.assertEqual([item['id'] for item in report['assets']], ['a01', 'a02'])
        self.assertEqual(report['counts']['local_assets'], 1)
        self.assertEqual(report['counts']['external_assets'], 2)

    def test_gap_lists_reasons_fallback_and_substitute(self):
        report = self.build(leads_path=None, grants_path=None, roots=[])
        gap = self.entry(report, 'a01')['gap']
        self.assertEqual(gap['asset_id'], 'a01')
        self.assertEqual(gap['reasons'], ['NO_LEAD'])
        self.assertEqual(gap['fallback'], '原创示意')
        self.assertEqual(gap['substitute'], sl.SUBSTITUTE)
        self.assertEqual(report['counts']['gaps'], 2)

    def test_asset_without_query_or_url_has_no_plan(self):
        pack = self.write_json('bare.json', [{'id': 'a11', 'role': '待定'}])
        report = sl.build(str(pack))
        self.assertEqual(report['assets'][0]['search_plan'], [])
        self.assertEqual(report['assets'][0]['gap']['reasons'], ['NO_LEAD', 'QUERY_MISSING'])


class Matching(LeadCase):
    def test_lead_stays_lead_without_grant(self):
        report = self.build(grants_path=None, roots=[])
        first = self.record(report, 'a01', 'L-01')
        self.assertEqual(first['status'], 'LEAD_ONLY')
        self.assertEqual(first['reasons'], ['GRANT_MISSING'])
        self.assertIsNone(first['candidate'])
        self.assertEqual(report['counts']['candidates'], 0)
        self.assertEqual(report['counts']['lead_only'], 2)
        self.assertIn('GRANT_MISSING', self.entry(report, 'a01')['gap']['reasons'])

    def test_granted_lead_with_matching_file_becomes_candidate(self):
        report = self.build()
        first = self.record(report, 'a01', 'L-01')
        self.assertEqual(first['status'], 'CANDIDATE')
        self.assertEqual(first['reasons'], [])
        self.assertEqual(first['match'], 'asset_ids')
        self.assertEqual(first['canonical'], 'bilibili:BV1xx411c7mD')
        self.assertEqual(first['candidate']['file'], 'media/clip.mp4')
        self.assertEqual(first['candidate']['evidence'], 'evidence/grant.json')
        self.assertEqual(first['candidate']['sha256'], self.sha)
        self.assertEqual(first['candidate']['bytes'], len(b'synthetic-media-bytes'))
        self.assertEqual(first['candidate']['scope'], '本机非商业试剪')
        self.assertIsNone(self.entry(report, 'a01')['gap'])
        self.assertEqual(report['counts']['candidates'], 1)
        self.assertEqual(report['counts']['lead_only'], 1)

    def test_grant_url_variants_match_the_same_lead(self):
        for url in ('https://bilibili.com/video/BV1xx411c7mD',
                    'https://www.bilibili.com/video/BV1xx411c7mD/',
                    'https://m.bilibili.com/video/BV1xx411c7mD?spm_id_from=1'):
            with self.subTest(url=url):
                self.grants = self.grants_file(self.grant(url=url))
                self.assertEqual(self.record(self.build(), 'a01', 'L-01')['status'], 'CANDIDATE')

    def test_short_and_long_youtube_forms_are_one_url(self):
        pack = self.write_json('yt.json', [{'id': 'a20', 'platform': 'youtube',
                                            'url': 'https://youtu.be/abcdefghijk'}])
        leads = self.write_json('yt-leads.json', make_leads(first={
            'id': 'L-01', 'platform': 'youtube', 'url': 'https://www.youtube.com/watch?v=abcdefghijk&t=30',
            'asset_ids': ['a20']}))
        report = sl.build(str(pack), leads_path=str(leads))
        record = report['assets'][0]['leads'][0]
        self.assertEqual(record['canonical'], 'youtube:abcdefghijk')
        self.assertEqual(record['match'], 'asset_ids')
        self.assertNotIn('URL_MISMATCH', record['reasons'])

    def test_keyword_match_needs_every_keyword(self):
        pack = self.write_json('kw.json', [{'id': 'a02', 'query': '港口 周转'}])
        report = sl.build(str(pack), leads_path=str(self.leads))
        self.assertEqual(self.record(report, 'a02', 'L-02')['match'], 'keyword')
        missing = self.write_json('kw-missing.json', [{'id': 'a02', 'query': '港口 周转 缺失词'}])
        report = sl.build(str(missing), leads_path=str(self.leads))
        self.assertEqual(report['assets'][0]['leads'], [])
        self.assertEqual(report['assets'][0]['gap']['reasons'], ['NO_LEAD'])

    def test_unmatched_lead_is_reported(self):
        extra = {'id': 'L-03', 'platform': 'pexels', 'url': 'https://www.pexels.com/video/1/',
                 'author': '合成作者', 'title': '无关素材'}
        self.leads = self.write_json('leads.json', make_leads(extra=[extra]))
        report = self.build(grants_path=None, roots=[])
        self.assertEqual([item['lead_id'] for item in report['unmatched_leads']], ['L-03'])
        self.assertEqual(report['unmatched_leads'][0]['reasons'], ['UNMATCHED'])

    def test_lead_referencing_unknown_asset_warns(self):
        self.leads = self.write_json('leads.json', make_leads(first={'asset_ids': ['a01', 'a99']}))
        report = self.build(grants_path=None, roots=[])
        self.assertTrue(any('a99' in item for item in report['warnings']))


class Verification(LeadCase):
    def test_author_mismatch_is_rejected(self):
        pack = self.write_json('author.json', {'assets': [dict(make_assets()[0], author='另一位作者')]})
        record = sl.build(str(pack), leads_path=str(self.leads),
                          grants_path=str(self.grants), roots=[str(self.root)])['assets'][0]['leads'][0]
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('AUTHOR_MISMATCH', record['reasons'])
        self.assertIsNone(record['candidate'])

    def test_author_unknown_stays_lead(self):
        self.leads = self.write_json('leads.json', make_leads(first={'author': None}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('AUTHOR_UNKNOWN', record['reasons'])

    def test_window_must_cover_requested_seconds(self):
        pack = self.write_json('window.json', {'assets': [dict(make_assets()[0], source_seconds=[320, 500])]})
        record = sl.build(str(pack), leads_path=str(self.leads),
                          grants_path=str(self.grants), roots=[str(self.root)])['assets'][0]['leads'][0]
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('WINDOW_OUT_OF_RANGE', record['reasons'])

    def test_point_inside_window_is_accepted(self):
        pack = self.write_json('point.json', {'assets': [dict(make_assets()[0], source_seconds=350)]})
        record = sl.build(str(pack), leads_path=str(self.leads),
                          grants_path=str(self.grants), roots=[str(self.root)])['assets'][0]['leads'][0]
        self.assertEqual(record['status'], 'CANDIDATE')
        self.assertEqual(self.entry(sl.build(str(pack)), 'a01')['source_seconds'], [350.0, 350.0])

    def test_window_unknown_stays_lead(self):
        self.leads = self.write_json('leads.json', make_leads(first={'window': None}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('WINDOW_UNKNOWN', record['reasons'])
        self.assertIsNone(record['window'])

    def test_window_longer_than_duration_is_rejected(self):
        self.leads = self.write_json('leads.json', make_leads(first={'duration': 350}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('WINDOW_EXCEEDS_DURATION', record['reasons'])

    def test_declared_platform_must_match_url_host(self):
        self.leads = self.write_json('leads.json', make_leads(first={'platform': 'youtube'}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('PLATFORM_MISMATCH', record['reasons'])

    def test_unknown_declared_platform_stays_lead(self):
        self.leads = self.write_json('leads.json', make_leads(first={'platform': '某短视频'}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('PLATFORM_UNKNOWN', record['reasons'])

    def test_asset_platform_must_match_lead(self):
        pack = self.write_json('platform.json', {'assets': [dict(make_assets()[0], platform='pexels')]})
        record = sl.build(str(pack), leads_path=str(self.leads),
                          grants_path=str(self.grants), roots=[str(self.root)])['assets'][0]['leads'][0]
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('ASSET_PLATFORM_MISMATCH', record['reasons'])

    def test_short_link_cannot_be_resolved_offline(self):
        self.leads = self.write_json('leads.json', make_leads(first={'url': 'https://b23.tv/abcdef'}))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('URL_UNRESOLVED', record['reasons'])
        self.assertEqual(record['canonical'], '')
        self.assertTrue(any('L-01' in item for item in self.build()['warnings']))

    def test_unverifiable_urls_stay_leads(self):
        cases = {'http://www.bilibili.com/video/BV1xx411c7mD': 'URL_SCHEME_UNSUPPORTED',
                 'https://example.org/video/1': 'PLATFORM_UNSUPPORTED',
                 'https://www.bilibili.com/video/': 'URL_UNRESOLVED',
                 'not a url': 'URL_INVALID',
                 'https://user@www.bilibili.com/video/BV1xx411c7mD': 'URL_INVALID'}
        for url, code in cases.items():
            with self.subTest(url=url):
                self.leads = self.write_json('leads.json', make_leads(first={'url': url}))
                record = self.record(self.build(), 'a01', 'L-01')
                self.assertEqual(record['status'], 'LEAD_ONLY')
                self.assertIn(code, record['reasons'])

    def test_url_mismatch_is_rejected(self):
        pack = self.write_json('mismatch.json', {'assets': [dict(make_assets()[0], url=OTHER_BILI_URL)]})
        record = sl.build(str(pack), leads_path=str(self.leads),
                          grants_path=str(self.grants), roots=[str(self.root)])['assets'][0]['leads'][0]
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('URL_MISMATCH', record['reasons'])

    def test_missing_registration_fields_stay_leads(self):
        for field, code in (('license', 'LICENSE_UNKNOWN'), ('accessed', 'ACCESSED_UNKNOWN'),
                            ('purpose', 'PURPOSE_UNKNOWN')):
            with self.subTest(field=field):
                self.leads = self.write_json('leads.json', make_leads(first={field: None}))
                record = self.record(self.build(), 'a01', 'L-01')
                self.assertEqual(record['status'], 'LEAD_ONLY')
                self.assertIn(code, record['reasons'])
                self.assertIsNone(record['candidate'])


class Authorization(LeadCase):
    def test_sha_mismatch_is_rejected(self):
        self.grants = self.grants_file(self.grant(sha256='0' * 64))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('SHA_MISMATCH', record['reasons'])
        self.assertIsNone(record['candidate'])

    def test_malformed_sha_stays_lead(self):
        self.grants = self.grants_file(self.grant(sha256='not-a-digest'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('GRANT_SHA_INVALID', record['reasons'])

    def test_file_outside_root_is_rejected_without_reading_it(self):
        outside = self.tmp / 'outside' / 'clip.mp4'
        outside.parent.mkdir()
        outside.write_bytes(b'synthetic-media-bytes')
        self.grants = self.grants_file(self.grant(file=str(outside)))
        with mock.patch.object(sl, '_sha256', side_effect=AssertionError('file must not be read')):
            record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('OUTSIDE_AUTHORIZED_ROOT', record['reasons'])

    def test_denied_media_path_is_rejected_without_reading_it(self):
        hidden = self.tmp / 'var' / 'clip.mp4'
        hidden.parent.mkdir()
        hidden.write_bytes(b'synthetic-media-bytes')
        self.grants = self.grants_file(self.grant(file=str(hidden)))
        with mock.patch.object(sl, '_sha256', side_effect=AssertionError('file must not be read')):
            record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('PATH_DENIED', record['reasons'])

    def test_unverified_lead_never_reads_the_file(self):
        self.leads = self.write_json('leads.json', make_leads(first={'license': None}))
        with mock.patch.object(sl, '_sha256', side_effect=AssertionError('file must not be read')):
            record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')

    def test_missing_file_stays_lead(self):
        self.grants = self.grants_file(self.grant(file=str(self.root / 'media' / 'absent.mp4')))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('FILE_MISSING', record['reasons'])

    def test_missing_evidence_stays_lead(self):
        self.grants = self.grants_file(self.grant(evidence=str(self.root / 'evidence' / 'absent.json')))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('EVIDENCE_MISSING', record['reasons'])

    def test_evidence_outside_root_is_rejected(self):
        outside = self.tmp / 'outside-evidence.json'
        outside.write_text('{}', encoding='utf-8')
        self.grants = self.grants_file(self.grant(evidence=str(outside)))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('EVIDENCE_OUTSIDE_AUTHORIZED_ROOT', record['reasons'])

    def test_relative_file_path_stays_lead(self):
        self.grants = self.grants_file(self.grant(file='media/clip.mp4'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('GRANT_FILE_NOT_ABSOLUTE', record['reasons'])

    def test_pending_grant_stays_lead(self):
        self.grants = self.grants_file(self.grant(status='pending'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('GRANT_NOT_GRANTED', record['reasons'])
        self.assertTrue(any('pending' in note for note in record['notes']))

    def test_revoked_grant_is_rejected(self):
        self.grants = self.grants_file(self.grant(status='revoked'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('GRANT_REVOKED', record['reasons'])

    def test_expired_grant_is_rejected_and_future_expiry_is_kept(self):
        self.grants = self.grants_file(self.grant(expires='2000-01-01'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'REJECTED')
        self.assertIn('GRANT_EXPIRED', record['reasons'])
        self.grants = self.grants_file(self.grant(expires='2999-01-01'))
        self.assertEqual(self.record(self.build(), 'a01', 'L-01')['status'], 'CANDIDATE')

    def test_incomplete_grant_stays_lead(self):
        self.grants = self.grants_file(self.grant(scope=''))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('GRANT_FIELD_MISSING', record['reasons'])
        self.assertTrue(any('scope' in note for note in record['notes']))

    def test_grant_bound_to_another_lead_does_not_count(self):
        self.grants = self.grants_file(self.grant(lead_id='L-99'))
        record = self.record(self.build(), 'a01', 'L-01')
        self.assertEqual(record['status'], 'LEAD_ONLY')
        self.assertIn('GRANT_MISSING', record['reasons'])

    def test_grants_require_a_root(self):
        self.fails('GRANTS_REQUIRE_ROOT', roots=[])

    def test_root_must_be_a_readable_directory(self):
        self.fails('ROOT_NOT_DIRECTORY', roots=[str(self.media)])
        hidden = self.tmp / 'var'
        hidden.mkdir()
        self.fails('ROOT_DENIED', roots=[str(hidden)])

    def test_second_root_can_hold_the_file(self):
        other = self.tmp / 'second'
        other.mkdir()
        moved = other / 'clip.mp4'
        moved.write_bytes(b'synthetic-media-bytes')
        self.grants = self.grants_file(self.grant(file=str(moved)))
        record = self.record(self.build(roots=[str(self.root), str(other)]), 'a01', 'L-01')
        self.assertEqual(record['status'], 'CANDIDATE')
        self.assertEqual(record['candidate']['file'], 'clip.mp4')


class Inputs(LeadCase):
    def production(self):
        return {'revision': 1, 'assets': make_assets()}

    def test_html_pack(self):
        pack = self.tmp / 'pack'
        pack.mkdir()
        (pack / 'index.html').write_text(make_html(make_brief(), self.production()), encoding='utf-8')
        report = sl.build(str(pack), leads_path=str(self.leads), grants_path=str(self.grants),
                          roots=[str(self.root)])
        self.assertEqual(report['source'], 'html')
        self.assertEqual(report['counts']['assets'], 3)
        self.assertEqual(self.record(report, 'a01', 'L-01')['status'], 'CANDIDATE')

    def test_pack_directory_with_named_brief(self):
        pack = self.tmp / 'named'
        pack.mkdir()
        (pack / rp.BRIEF_FILE).write_text(json.dumps(make_brief(), ensure_ascii=False), encoding='utf-8')
        (pack / rp.PRODUCTION_FILE).write_text(json.dumps(self.production(), ensure_ascii=False),
                                               encoding='utf-8')
        report = sl.build(str(pack / rp.BRIEF_FILE))
        self.assertEqual(report['source'], 'json')
        self.assertEqual(report['counts']['external_assets'], 2)

    def test_old_brief_adopts_sibling_production(self):
        pack = self.tmp / 'old'
        pack.mkdir()
        (pack / 'original-brief.json').write_text(json.dumps(make_brief(), ensure_ascii=False),
                                                  encoding='utf-8')
        (pack / rp.PRODUCTION_FILE).write_text(json.dumps(self.production(), ensure_ascii=False),
                                               encoding='utf-8')
        report = sl.build(str(pack / 'original-brief.json'))
        self.assertEqual(report['source'], 'brief')
        self.assertEqual(report['counts']['assets'], 3)

    def test_brief_without_production_has_no_assets(self):
        lonely = self.tmp / 'lonely'
        lonely.mkdir()
        pack = lonely / 'original-brief.json'
        pack.write_text(json.dumps(make_brief(), ensure_ascii=False), encoding='utf-8')
        report = sl.build(str(pack))
        self.assertEqual(report['assets'], [])
        self.assertTrue(any('production.json' in item for item in report['warnings']))

    def test_bare_assets_array(self):
        pack = self.write_json('assets.json', make_assets())
        self.assertEqual(sl.build(str(pack))['source'], 'assets')

    def test_production_document(self):
        self.assertEqual(sl.build(str(self.pack))['source'], 'production')

    def test_missing_and_unsupported_inputs(self):
        with self.assertRaises(sl.LeadError) as caught:
            sl.build(str(self.tmp / 'absent.json'))
        self.assertEqual(caught.exception.code, 'INPUT_UNREADABLE')
        with self.assertRaises(sl.LeadError) as caught:
            sl.build(str(self.tmp / 'absent.html'))
        self.assertEqual(caught.exception.code, 'INPUT_NOT_FOUND')
        notes = self.tmp / 'notes.txt'
        notes.write_text('text', encoding='utf-8')
        with self.assertRaises(sl.LeadError) as caught:
            sl.build(str(notes))
        self.assertEqual(caught.exception.code, 'UNSUPPORTED_INPUT')

    def test_input_under_var_is_denied(self):
        hidden = self.tmp / 'var'
        hidden.mkdir()
        (hidden / 'production.json').write_text(json.dumps(self.production()), encoding='utf-8')
        with self.assertRaises(sl.LeadError) as caught:
            sl.build(str(hidden / 'production.json'))
        self.assertEqual(caught.exception.code, 'PATH_DENIED')

    def test_malformed_documents(self):
        cases = [('{"assets": [}', 'INVALID_JSON'),
                 ('{"assets": [], "assets": []}', 'DUPLICATE_JSON_KEY'),
                 ('{"assets": [], "x": NaN}', 'INVALID_JSON'),
                 ('{"assets": {}}', 'INVALID_PRODUCTION'),
                 ('[1, 2]', 'INVALID_PRODUCTION'),
                 ('{"format": "other@1"}', 'INVALID_PRODUCTION')]
        for text, code in cases:
            with self.subTest(text=text):
                path = self.tmp / 'broken.json'
                path.write_text(text, encoding='utf-8')
                with self.assertRaises(sl.LeadError) as caught:
                    sl.build(str(path))
                self.assertEqual(caught.exception.code, code)

    def test_oversize_document(self):
        with mock.patch.object(sl, 'MAX_DOCUMENT_BYTES', 16):
            self.fails('INPUT_TOO_LARGE', leads_path=None, grants_path=None, roots=[])

    def test_asset_shape_is_checked(self):
        cases = [([{'role': '无 id'}], 'INVALID_PRODUCTION'),
                 ([{'id': 'a01'}, {'id': 'a01'}], 'DUPLICATE_ASSET_ID'),
                 ([{'id': 'a01', 'source_seconds': [20, 10]}], 'INVALID_PRODUCTION'),
                 ([{'id': 'a01', 'source_seconds': True}], 'INVALID_PRODUCTION'),
                 ([{'id': 'a01', 'url': 7}], 'INVALID_PRODUCTION'),
                 ([{'id': 'a01', 'query': ' '.join(f'词{index}' for index in range(20))}], 'INVALID_PRODUCTION'),
                 ('not a list', 'INVALID_PRODUCTION')]
        for payload, code in cases:
            with self.subTest(payload=str(payload)[:40]):
                pack = self.write_json('shape.json', payload)
                with self.assertRaises(sl.LeadError) as caught:
                    sl.build(str(pack))
                self.assertEqual(caught.exception.code, code)

    def test_lead_catalog_is_checked(self):
        cases = [({'format': 'other@1', 'leads': []}, 'INVALID_LEADS'),
                 ({'format': sl.CATALOG_FORMAT, 'leads': {}}, 'INVALID_LEADS'),
                 ({'format': sl.CATALOG_FORMAT, 'leads': [], 'extra': 1}, 'UNKNOWN_FIELD'),
                 (make_leads(first={'download': 'https://example.org/file'}), 'UNKNOWN_FIELD'),
                 (make_leads(first={'id': 'L-02'}), 'DUPLICATE_LEAD_ID'),
                 (make_leads(first={'window': [20, 10]}), 'INVALID_LEADS'),
                 (make_leads(first={'accessed': '2026-13-01'}), 'INVALID_LEADS'),
                 (make_leads(first={'duration': 0}), 'INVALID_LEADS'),
                 (make_leads(first={'url': None}), 'INVALID_LEADS')]
        for payload, code in cases:
            with self.subTest(code=code, payload=str(payload)[:60]):
                self.leads = self.write_json('leads.json', payload)
                self.fails(code, grants_path=None, roots=[])

    def test_grant_document_is_checked(self):
        documents = [({'format': 'other@1', 'grants': []}, 'INVALID_GRANTS'),
                     ({'format': sl.GRANTS_FORMAT, 'grants': {}}, 'INVALID_GRANTS'),
                     ({'format': sl.GRANTS_FORMAT, 'grants': [], 'roots': []}, 'UNKNOWN_FIELD')]
        for payload, code in documents:
            with self.subTest(code=code, payload=str(payload)[:50]):
                self.grants = self.write_json('grants.json', payload)
                self.fails(code)
        for overrides, code in (({'status': 'maybe'}, 'INVALID_GRANTS'),
                                ({'expires': 'soon'}, 'INVALID_GRANTS'),
                                ({'extra': 'x'}, 'UNKNOWN_FIELD'),
                                ({'id': None}, 'INVALID_GRANTS')):
            with self.subTest(code=code, overrides=str(overrides)):
                self.grants = self.grants_file(self.grant(**overrides))
                self.fails(code)

    def test_empty_grant_list_still_needs_a_root(self):
        self.grants = self.write_json('grants.json', {'format': sl.GRANTS_FORMAT, 'grants': []})
        self.fails('GRANTS_REQUIRE_ROOT', roots=[])


class Report(LeadCase):
    def test_report_hides_absolute_media_paths(self):
        report = self.build()
        candidates = [record['candidate'] for item in report['assets']
                      for record in item['leads'] if record['candidate']]
        self.assertEqual(len(candidates), 1)
        blob = json.dumps(candidates, ensure_ascii=False)
        self.assertNotIn(str(self.root), blob)
        self.assertNotIn(str(self.tmp), blob)
        self.assertFalse(candidates[0]['file'].startswith('/'))

    def test_repeat_run_is_identical(self):
        self.assertEqual(self.build(), self.build())

    def test_policy_and_notice_are_stated(self):
        report = self.build()
        self.assertEqual(report['policy'], {'network': False, 'auto_download': False,
                                            'directory_scan': False, 'recursion': False})
        self.assertIn('不授权下载', report['notice'])
        self.assertEqual(report['format'], sl.FORMAT)

    def test_build_writes_nothing(self):
        before = self.snapshot()
        self.build()
        self.assertEqual(self.snapshot(), before)

    def test_missing_rights_warns(self):
        report = self.build(grants_path=None, roots=[])
        self.assertTrue(any('a02' in item and 'rights' in item for item in report['warnings']))


class CommandLine(LeadCase):
    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = sl.main(list(args))
        return code, out.getvalue(), err.getvalue()

    def args(self, out=None):
        values = [str(self.pack), '--leads', str(self.leads), '--grants', str(self.grants),
                  '--root', str(self.root)]
        return values + (['--out', str(out)] if out else [])

    def test_success_prints_report(self):
        code, out, err = self.run_cli(*self.args())
        self.assertEqual((code, err), (0, ''))
        report = json.loads(out)
        self.assertEqual(report['state'], 'OK')
        self.assertEqual(report['counts']['candidates'], 1)

    def test_out_file_is_new_and_never_overwritten(self):
        target = self.tmp / 'report.json'
        code, out, err = self.run_cli(*self.args(target))
        self.assertEqual((code, err), (0, ''))
        self.assertEqual(json.loads(target.read_text(encoding='utf-8')), json.loads(out))
        code, out, err = self.run_cli(*self.args(target))
        self.assertEqual((code, out), (1, ''))
        self.assertEqual(err.splitlines()[0], 'OUTPUT_EXISTS')

    def test_failure_prints_code_and_writes_nothing(self):
        self.leads = self.write_json('leads.json', make_leads(first={'fetch': 'https://example.org'}))
        target = self.tmp / 'report.json'
        code, out, err = self.run_cli(*self.args(target))
        self.assertEqual((code, out), (1, ''))
        self.assertEqual(err.splitlines()[0], 'UNKNOWN_FIELD')
        self.assertFalse(target.exists())

    def test_usage(self):
        with self.assertRaises(SystemExit) as caught:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                sl.main([])
        self.assertEqual(caught.exception.code, 2)


class Safety(LeadCase):
    def test_module_has_no_network_execution_or_scan_primitives(self):
        source = Path(sl.__file__).read_text(encoding='utf-8')
        for banned in ('subprocess', 'urllib', 'urlopen', 'requests', 'socket', 'http.client', 'ftplib',
                       'eval(', 'exec(', 'os.system', 'popen', 'os.walk', 'os.listdir', 'scandir',
                       'iterdir', 'rglob', 'glob(', 'shutil'):
            self.assertNotIn(banned, source)

    def test_denied_paths_cover_var_and_private_state(self):
        self.assertTrue(sl._denied('/var/tmp/clip.mp4'))
        self.assertTrue(sl._denied(os.path.join(os.getcwd(), 'var', 'main-transfer', 'x.json')))
        self.assertTrue(sl._denied(os.path.join(os.path.expanduser('~'), '.local', 'state', 'x')))
        self.assertFalse(sl._denied(os.path.join(os.getcwd(), 'docs', 'process', 'x.json')))


if __name__ == '__main__':
    unittest.main()
