"""Synthetic-fixture tests for research_pack.py. No real pack, no network, no Host."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
import research_pack as rp


def make_brief(**overrides):
    data = {
        'format': 'narralens.conversation-video-brief@1',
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
        'constraints': {'must_keep': ['合成保留'], 'must_avoid': [], 'visual_preferences': [], 'voice_intent': None},
        'draft': {'outline': [{'heading': '第一章', 'point': '合成回答', 'material_ids': ['m-001']}], 'script': None},
        'open_questions': ['合成待定'],
        'coverage': {'scope': 'visible_conversation_only', 'limitations': [], 'omitted_private_details': []},
    }
    data.update(overrides)
    return data


def make_production(**overrides):
    data = {
        'revision': 1,
        'changes': [],
        'account': {'id': None, 'character': None, 'voice': None, 'avoid': []},
        'argument': [{'materials': ['m-001'], 'claim': '合成看法', 'counter': '另一种解释', 'limits': '适用范围'}],
        'shots': [{'id': 's01', 'chapter': 1, 'seconds': 8, 'materials': ['m-001'],
                   'picture': '合成画面', 'sound': '合成声源', 'asset_ids': ['a01'], 'fallback': '替代画面'}],
        'charts': [{'shot': 's01', 'fields': ['年份', '数值'], 'rows': [[2024, 1.5]],
                    'unit': '万亿', 'denominator': None, 'period': '2024', 'materials': ['m-002'],
                    'formula': None, 'reveal': '先看单位'}],
        'assets': [{'id': 'a01', 'role': '研究', 'platform': None, 'author': None, 'url': None,
                    'query': None, 'source_seconds': None, 'rights': '待核', 'fallback': '替代'}],
        'humor': [{'shot': 's01', 'purpose': '缓和', 'idea': '原创反应', 'without': '原剪法'}],
        'covers': [{'title': '候选标题', 'image': '构图'}],
        'pending': [],
    }
    data.update(overrides)
    return data


def block(name, payload):
    return f'<script type="application/json" id="{name}">{json.dumps(payload, ensure_ascii=False)}</script>'


def make_html(brief=None, production=None, body=''):
    parts = ['<!doctype html><html><head><meta charset="utf-8"><title>合成包</title></head><body>',
             '<h1>合成观点</h1>', body]
    if brief is not None:
        parts.append(block(rp.BRIEF_ID, brief))
    if production is not None:
        parts.append(block(rp.PRODUCTION_ID, production))
    parts.append('</body></html>')
    return ''.join(parts)


class PackCase(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix='narralens-research-pack-'))
        self.addCleanup(lambda: __import__('shutil').rmtree(self.tmp, ignore_errors=True))
        self.out = self.tmp / 'out'

    def write(self, name, text):
        path = self.tmp / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding='utf-8')
        return path

    def html_pack(self, brief=None, production=None, name='index.html', body=''):
        return self.write(name, make_html(brief if brief is not None else make_brief(), production, body))

    def fails(self, code, input_path, out_dir=None):
        with self.assertRaises(rp.PackError) as caught:
            rp.build(str(input_path), str(out_dir or self.out))
        self.assertEqual(caught.exception.code, code, caught.exception.detail)
        return caught.exception

    def read_out(self, name):
        return json.loads((self.out / name).read_text(encoding='utf-8'))


class HappyPath(PackCase):
    def test_studio_selected_html_only(self):
        import studio
        selected=self.html_pack(production=make_production(),body='<script>throw 1</script>')
        self.write(rp.BRIEF_FILE, 'bad sibling')
        data=studio.review_pack(selected)
        self.assertEqual(data['title'],'合成题目')
        self.assertIn('https://example.org/synthetic',data['brief'])
        self.assertNotIn('throw',data['brief'])
        with self.assertRaises(ValueError):studio.desk('research',dict(path=str(selected)))

    def test_html_with_both_blocks(self):
        source = self.html_pack(production=make_production())
        report = rp.build(str(source), str(self.out))
        self.assertEqual(report['state'], 'OK')
        self.assertEqual(report['source'], 'html')
        self.assertEqual(report['brief_file'], rp.BRIEF_FILE)
        self.assertEqual(report['production_file'], rp.PRODUCTION_FILE)
        self.assertEqual(report['counts'], {'materials': 2, 'outline': 1, 'shots': 1, 'charts': 1, 'assets': 1})
        self.assertEqual(sorted(p.name for p in self.out.iterdir()), [rp.BRIEF_FILE, rp.PRODUCTION_FILE])
        self.assertEqual(self.read_out(rp.BRIEF_FILE), make_brief())
        self.assertEqual(self.read_out(rp.PRODUCTION_FILE), make_production())
        self.assertEqual(rp.validate_brief(self.read_out(rp.BRIEF_FILE)), make_brief())
        self.assertLessEqual((self.out / rp.BRIEF_FILE).stat().st_size, rp.MAX_BRIEF_BYTES)

    def test_html_brief_only_writes_no_production(self):
        source = self.html_pack()
        report = rp.build(str(source), str(self.out))
        self.assertIsNone(report['production_file'])
        self.assertEqual([p.name for p in self.out.iterdir()], [rp.BRIEF_FILE])

    def test_old_json_brief_only(self):
        source = self.write('original-brief.json', json.dumps(make_brief(), ensure_ascii=False))
        report = rp.build(str(source), str(self.out))
        self.assertEqual(report['source'], 'json')
        self.assertIsNone(report['production_file'])
        self.assertEqual(self.read_out(rp.BRIEF_FILE), make_brief())

    def test_named_brief_adopts_sibling_production(self):
        source = self.write(rp.BRIEF_FILE, json.dumps(make_brief(), ensure_ascii=False))
        self.write(rp.PRODUCTION_FILE, json.dumps(make_production(), ensure_ascii=False))
        report = rp.build(str(source), str(self.out))
        self.assertEqual(report['production_file'], rp.PRODUCTION_FILE)
        self.assertEqual(report['checked_siblings'], [rp.PRODUCTION_FILE])

    def test_unnamed_brief_ignores_sibling_production(self):
        source = self.write('original-brief.json', json.dumps(make_brief(), ensure_ascii=False))
        self.write(rp.PRODUCTION_FILE, json.dumps(make_production(), ensure_ascii=False))
        report = rp.build(str(source), str(self.out))
        self.assertIsNone(report['production_file'])

    def test_directory_input_with_matching_siblings(self):
        folder = self.tmp / 'pack'
        folder.mkdir()
        (folder / 'index.html').write_text(make_html(make_brief(), make_production()), encoding='utf-8')
        (folder / rp.BRIEF_FILE).write_text(json.dumps(make_brief(), ensure_ascii=False, indent=2), encoding='utf-8')
        (folder / rp.PRODUCTION_FILE).write_text(json.dumps(make_production(), ensure_ascii=False, indent=2), encoding='utf-8')
        report = rp.build(str(folder), str(self.out))
        self.assertEqual(report['source'], 'html')
        self.assertEqual(report['checked_siblings'], [rp.BRIEF_FILE, rp.PRODUCTION_FILE])

    def test_directory_without_pack(self):
        folder = self.tmp / 'empty'
        folder.mkdir()
        self.fails('INPUT_NOT_FOUND', folder)

    def test_object_rows_and_comment_blocks(self):
        production = make_production()
        production['charts'][0]['rows'] = [{'年份': 2024, '数值': 1.5}]
        body = '<!-- ' + block(rp.BRIEF_ID, make_brief(title='注释里的旧块')) + ' -->'
        source = self.html_pack(production=production, body=body)
        report = rp.build(str(source), str(self.out))
        self.assertEqual(report['state'], 'OK')
        self.assertEqual(self.read_out(rp.BRIEF_FILE)['title'], '合成题目')

    def test_source_seconds_point_and_window(self):
        production = make_production()
        production['assets'][0]['source_seconds'] = 12.5
        rp.build(str(self.html_pack(production=production)), str(self.out))
        self.assertEqual(self.read_out(rp.PRODUCTION_FILE)['assets'][0]['source_seconds'], 12.5)
        window = make_production()
        window['assets'][0]['source_seconds'] = [12.5, 20]
        other = self.tmp / 'out2'
        rp.build(str(self.html_pack(production=window, name='window.html')), str(other))
        written = json.loads((other / rp.PRODUCTION_FILE).read_text(encoding='utf-8'))
        self.assertEqual(written['assets'][0]['source_seconds'], [12.5, 20])

    def test_pacing_summary_chart_allowed_with_warning(self):
        production = make_production()
        production['charts'] = [{'shot': 's01', 'fields': ['章节', '秒数'], 'rows': [['第一章', 8]],
                                 'unit': '秒', 'denominator': 8, 'period': None, 'materials': [],
                                 'formula': '每章秒数为所属镜头预计秒数之和', 'reveal': '先看总量，不入片'}]
        report = rp.build(str(self.html_pack(production=production)), str(self.out))
        self.assertTrue(any('节奏汇总' in item for item in report['warnings']))

    def test_pacing_summary_two_chapters(self):
        brief = make_brief()
        brief['draft']['outline'] = [{'heading': '第一章', 'point': '合成回答', 'material_ids': ['m-001']},
                                     {'heading': '第二章', 'point': '合成回答二', 'material_ids': ['m-002']}]
        production = make_production()
        production['shots'] = [
            {'id': 's01', 'chapter': 1, 'seconds': 8, 'materials': ['m-001'], 'picture': '画面',
             'sound': '声源', 'asset_ids': ['a01'], 'fallback': '替代'},
            {'id': 's02', 'chapter': 2, 'seconds': 12, 'materials': ['m-002'], 'picture': '画面',
             'sound': '声源', 'asset_ids': [], 'fallback': '替代'},
            {'id': 's03', 'chapter': 2, 'seconds': 3, 'materials': ['m-002'], 'picture': '画面',
             'sound': '声源', 'asset_ids': [], 'fallback': '替代'},
        ]
        production['charts'] = [{'shot': 's01', 'fields': ['章节', '秒数'],
                                 'rows': [['第一章', 8], ['第二章', 15]],
                                 'unit': '秒', 'denominator': 23, 'period': None, 'materials': [],
                                 'formula': '每章秒数为所属镜头预计秒数之和', 'reveal': '先看总量，不入片'}]
        report = rp.build(str(self.html_pack(brief=brief, production=production)), str(self.out))
        self.assertEqual(report['state'], 'OK')
        self.assertTrue(any('节奏汇总' in item for item in report['warnings']))

    def test_repeat_run_is_byte_identical(self):
        source = self.html_pack(production=make_production())
        other = self.tmp / 'out2'
        rp.build(str(source), str(self.out))
        rp.build(str(source), str(other))
        for name in (rp.BRIEF_FILE, rp.PRODUCTION_FILE):
            self.assertEqual((self.out / name).read_bytes(), (other / name).read_bytes())

    def test_unread_script_is_reported_not_run(self):
        source = self.html_pack(body='<script>window.__touched = true;</script>')
        report = rp.build(str(source), str(self.out))
        self.assertTrue(any('left unread' in item for item in report['warnings']))
        self.assertEqual(sorted(p.name for p in self.out.iterdir()), [rp.BRIEF_FILE])


class Rejections(PackCase):
    def test_duplicate_block(self):
        source = self.write('index.html', make_html(make_brief()) + block(rp.BRIEF_ID, make_brief()))
        self.fails('DUPLICATE_BLOCK', source)

    def test_executable_block_with_pack_id(self):
        source = self.write('index.html', make_html(make_brief()) +
                            '<script type="text/javascript" id="narralens-production">alert(1)</script>')
        self.fails('EXECUTABLE_BLOCK', source)

    def test_missing_brief_block(self):
        source = self.write('index.html', make_html(None, make_production()))
        self.fails('BRIEF_BLOCK_MISSING', source)

    def test_malformed_html(self):
        source = self.write('index.html', '<html><body><script type="application/json" id="narralens-brief">{}')
        self.fails('MALFORMED_HTML', source)

    def test_duplicate_json_key(self):
        source = self.write('index.html', '<script type="application/json" id="narralens-brief">'
                                           '{"format":"a","format":"b"}</script>')
        self.fails('DUPLICATE_JSON_KEY', source)

    def test_invalid_json(self):
        source = self.write('index.html', '<script type="application/json" id="narralens-brief">{nope}</script>')
        self.fails('INVALID_JSON', source)

    def test_non_finite_number(self):
        source = self.write('index.html', '<script type="application/json" id="narralens-brief">'
                                           '{"format":"narralens.conversation-video-brief@1","x":NaN}</script>')
        self.fails('INVALID_JSON', source)

    def test_invalid_utf8(self):
        path = self.tmp / 'index.html'
        path.write_bytes(b'<script type="application/json" id="narralens-brief">\xff\xfe</script>')
        self.fails('INVALID_UTF8', path)

    def test_bom_is_accepted(self):
        source = self.tmp / 'brief.json'
        source.write_bytes(b'\xef\xbb\xbf' + json.dumps(make_brief(), ensure_ascii=False).encode('utf-8'))
        self.assertEqual(rp.build(str(source), str(self.out))['state'], 'OK')

    def test_sibling_brief_conflict(self):
        source = self.html_pack()
        self.write(rp.BRIEF_FILE, json.dumps(make_brief(title='另一版'), ensure_ascii=False))
        self.fails('SIBLING_JSON_CONFLICT', source)

    def test_sibling_production_without_block(self):
        source = self.html_pack()
        self.write(rp.PRODUCTION_FILE, json.dumps(make_production(), ensure_ascii=False))
        self.fails('SIBLING_JSON_CONFLICT', source)

    def test_sibling_production_conflict(self):
        source = self.html_pack(production=make_production())
        self.write(rp.PRODUCTION_FILE, json.dumps(make_production(revision=2), ensure_ascii=False))
        self.fails('SIBLING_JSON_CONFLICT', source)

    def test_duplicate_material_id(self):
        brief = make_brief()
        brief['materials'][1]['id'] = 'm-001'
        self.fails('DUPLICATE_MATERIAL_ID', self.html_pack(brief))

    def test_outline_reference_broken(self):
        brief = make_brief()
        brief['draft']['outline'][0]['material_ids'] = ['m-404']
        self.fails('UNKNOWN_MATERIAL_REFERENCE', self.html_pack(brief))

    def test_outline_reference_repeated(self):
        brief = make_brief()
        brief['draft']['outline'][0]['material_ids'] = ['m-001', 'm-001']
        self.fails('INVALID_CONVERSATION_BRIEF', self.html_pack(brief))

    def test_unknown_brief_field(self):
        self.fails('INVALID_CONVERSATION_BRIEF', self.html_pack(make_brief(shots=[])))

    def test_bad_material_kind(self):
        brief = make_brief()
        brief['materials'][0]['kind'] = 'rumour'
        self.fails('INVALID_CONVERSATION_BRIEF', self.html_pack(brief))

    def test_source_provided_without_url(self):
        brief = make_brief()
        brief['materials'][1]['source_urls'] = []
        self.fails('INVALID_CONVERSATION_BRIEF', self.html_pack(brief))

    def test_user_confirmed_without_evidence(self):
        brief = make_brief()
        brief['decisions'] = [{'text': '合成选择', 'status': 'user_confirmed', 'conversation_evidence': None}]
        self.fails('INVALID_CONVERSATION_BRIEF', self.html_pack(brief))

    def test_shot_material_broken(self):
        production = make_production()
        production['shots'][0]['materials'] = ['m-404']
        self.fails('UNKNOWN_MATERIAL_REFERENCE', self.html_pack(production=production))

    def test_shot_chapter_broken(self):
        production = make_production()
        production['shots'][0]['chapter'] = 2
        self.fails('UNKNOWN_CHAPTER_REFERENCE', self.html_pack(production=production))

    def test_shot_asset_broken(self):
        production = make_production()
        production['shots'][0]['asset_ids'] = ['a99']
        self.fails('UNKNOWN_ASSET_REFERENCE', self.html_pack(production=production))

    def test_humor_shot_broken(self):
        production = make_production()
        production['humor'][0]['shot'] = 's99'
        self.fails('UNKNOWN_SHOT_REFERENCE', self.html_pack(production=production))

    def test_chart_shot_broken(self):
        production = make_production()
        production['charts'][0]['shot'] = 's99'
        self.fails('UNKNOWN_SHOT_REFERENCE', self.html_pack(production=production))

    def test_chart_source_missing(self):
        production = make_production()
        production['charts'][0]['materials'] = []
        self.fails('CHART_SOURCE_MISSING', self.html_pack(production=production))

    def test_chart_material_broken(self):
        production = make_production()
        production['charts'][0]['materials'] = ['m-404']
        self.fails('UNKNOWN_MATERIAL_REFERENCE', self.html_pack(production=production))

    def test_chart_without_data(self):
        production = make_production()
        production['charts'][0]['fields'] = []
        production['charts'][0]['rows'] = []
        self.fails('CHART_DATA_MISSING', self.html_pack(production=production))

    def test_chart_rows_without_fields(self):
        production = make_production()
        production['charts'][0]['fields'] = []
        self.fails('CHART_FIELDS_MISSING', self.html_pack(production=production))

    def test_chart_row_length_mismatch(self):
        production = make_production()
        production['charts'][0]['rows'] = [[2024]]
        self.fails('CHART_ROW_MISMATCH', self.html_pack(production=production))

    def test_chart_row_not_scalar(self):
        production = make_production()
        production['charts'][0]['rows'] = [[2024, {'nested': 1}]]
        self.fails('CHART_ROW_NOT_SCALAR', self.html_pack(production=production))

    def test_chart_shot_missing(self):
        production = make_production()
        del production['charts'][0]['shot']
        self.fails('CHART_SHOT_MISSING', self.html_pack(production=production))

    def test_duplicate_shot_id(self):
        production = make_production()
        production['shots'].append(dict(production['shots'][0]))
        self.fails('DUPLICATE_SHOT_ID', self.html_pack(production=production))

    def test_duplicate_asset_id(self):
        production = make_production()
        production['assets'].append(dict(production['assets'][0]))
        self.fails('DUPLICATE_ASSET_ID', self.html_pack(production=production))

    def test_duplicate_reference_in_one_list(self):
        production = make_production()
        production['shots'][0]['materials'] = ['m-001', 'm-001']
        self.fails('DUPLICATE_REFERENCE', self.html_pack(production=production))

    def test_production_revision_invalid(self):
        self.fails('INVALID_PRODUCTION', self.html_pack(production=make_production(revision=0)))

    def test_source_seconds_rejected(self):
        for value in (-1, [20, 20], [20, 10], [-1, 5], [1], [1, 2, 3], '12', [1, '2'], True):
            production = make_production()
            production['assets'][0]['source_seconds'] = value
            with self.subTest(value=value):
                self.fails('INVALID_PRODUCTION', self.html_pack(production=production, name='bad.html'))

    def test_pacing_summary_must_match_shot_seconds(self):
        base = {'shot': 's01', 'fields': ['章节', '秒数'], 'unit': '秒', 'period': None, 'materials': [],
                'formula': '每章秒数为所属镜头预计秒数之和', 'reveal': '先看总量，不入片'}
        cases = [
            ({'rows': [['第一章', 9]], 'denominator': 9}, 'row seconds differ'),
            ({'rows': [['第一章', 8]], 'denominator': 90}, 'denominator differs'),
            ({'rows': [['第一章', 8], ['第二章', 0]], 'denominator': 8}, 'row count differs'),
            ({'rows': [['第一章', '8']], 'denominator': 8}, 'second column not numeric'),
            ({'rows': [], 'denominator': 8}, 'no rows'),
        ]
        for overrides, label in cases:
            production = make_production(charts=[dict(base, **overrides)])
            with self.subTest(label):
                self.fails('CHART_PACING_UNVERIFIED', self.html_pack(production=production, name='pacing.html'))

    def test_seconds_chart_without_formula_still_needs_source(self):
        production = make_production(charts=[{'shot': 's01', 'fields': ['章节', '秒数'], 'rows': [['第一章', 8]],
                                              'unit': '秒', 'denominator': 8, 'period': None, 'materials': [],
                                              'formula': None, 'reveal': None}])
        self.fails('CHART_SOURCE_MISSING', self.html_pack(production=production))

    def test_production_as_input(self):
        source = self.write('production.json', json.dumps(make_production(), ensure_ascii=False))
        self.fails('INPUT_IS_PRODUCTION', source)

    def test_unsupported_and_missing_input(self):
        self.fails('UNSUPPORTED_INPUT', self.write('notes.txt', 'text'))
        self.fails('INPUT_NOT_FOUND', self.tmp / 'nope.html')

    def test_oversize_json_and_html(self):
        source = self.write(rp.BRIEF_FILE, json.dumps(make_brief(), ensure_ascii=False))
        with mock.patch.object(rp, 'MAX_BRIEF_BYTES', 64):
            self.fails('INPUT_TOO_LARGE', source)
        with mock.patch.object(rp, 'MAX_HTML_BYTES', 64):
            self.fails('INPUT_TOO_LARGE', self.html_pack())

    def test_output_dir_must_be_new(self):
        source = self.html_pack()
        self.out.mkdir()
        (self.out / 'keep.txt').write_text('user file', encoding='utf-8')
        self.fails('OUTPUT_DIR_NOT_EMPTY', source)
        self.assertEqual([p.name for p in self.out.iterdir()], ['keep.txt'])
        blocker = self.write('blocker.txt', 'not a directory')
        self.fails('OUTPUT_NOT_DIRECTORY', source, blocker)
        self.assertEqual(blocker.read_text(encoding='utf-8'), 'not a directory')

    def test_failure_writes_nothing(self):
        source = self.html_pack(production=make_production(charts=[{'shot': 's01', 'fields': ['a'], 'rows': [[1]],
                                                                   'materials': []}]))
        self.fails('CHART_SOURCE_MISSING', source)
        self.assertFalse(self.out.exists())

    def test_module_has_no_execution_or_network_primitives(self):
        source = Path(rp.__file__).read_text(encoding='utf-8')
        for banned in ('subprocess', 'urllib', 'requests', 'socket', 'eval(', 'exec(', 'os.system', 'popen'):
            self.assertNotIn(banned, source)


class CommandLine(PackCase):
    def run_cli(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = rp.main(list(args))
        return code, out.getvalue(), err.getvalue()

    def test_success_prints_report(self):
        source = self.html_pack(production=make_production())
        code, out, err = self.run_cli(str(source), str(self.out))
        self.assertEqual((code, err), (0, ''))
        report = json.loads(out)
        self.assertEqual(report['state'], 'OK')
        self.assertEqual(report['production_file'], rp.PRODUCTION_FILE)

    def test_failure_prints_code(self):
        code, out, err = self.run_cli(str(self.html_pack(make_brief(extra=1))), str(self.out))
        self.assertEqual((code, out), (1, ''))
        self.assertEqual(err.splitlines()[0], 'INVALID_CONVERSATION_BRIEF')
        self.assertFalse(self.out.exists())

    def test_usage(self):
        code, out, err = self.run_cli(str(self.tmp))
        self.assertEqual((code, out), (2, ''))
        self.assertIn('USAGE', err)


if __name__ == '__main__':
    unittest.main()
