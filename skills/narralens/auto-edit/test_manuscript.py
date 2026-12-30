import unittest
from unittest.mock import patch
import tempfile
from pathlib import Path
import studio_director as sd


class Manuscript(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.p=Path(tmp.name)
        self.d=dict(mode='knowledge',revision='',plan=[],brief='假设\n研究',dialog=[])

    def draft(self,body):
        with patch.object(sd,'ask',side_effect=AssertionError('unexpected inference')):
            return sd.propose(self.p,self.d,dict(text='预览长稿\n'+body))

    def test_large(self):
        self.draft('\n\n'.join('依据第%d行\n'%(i%2+1)+'\n'.join(
            f'第{i}章第{j}句，别改动声音。' for j in range(6)) for i in range(40)))
        self.assertEqual(self.d['plan'],[])
        with self.assertRaisesRegex(ValueError,'pending'):self.draft('一\n二')
        sd.confirm(self.p,self.d,self.d['pending'],'apply')
        self.assertEqual(len(self.d['plan']),240)
        self.assertEqual(self.d['plan'][-1]['chapter'],40)
        self.d['brief']='假设\n'
        self.assertEqual(sd.stale_shots(self.d),[i+1 for i in range(240) if i//6%2])

    def test_trim_is_reversible_and_keeps_bindings(self):
        self.draft('依据第1行\n一\n二\n\n三\n四\n\n依据第2行\n五\n六')
        sd.confirm(self.p,self.d,self.d['pending'],'apply')
        before=self.d['plan']
        for bad in ['2、2','4','1、2、3','0']:
            with self.assertRaisesRegex(ValueError,'trim chapters'):
                sd.propose(self.p,self.d,dict(text='预览删去第'+bad+'章'))
        sd.propose(self.p,self.d,dict(text='预览删去第2章'))
        self.assertEqual(len(self.d['plan']),6)
        self.assertEqual(len(self.d['pending']['changes']),1)
        sd.confirm(self.p,self.d,self.d['pending'],'apply')
        self.assertEqual(self.d['plan'],before[:2]+[dict(r,chapter=2) for r in before[4:]])
        sd.propose(self.p,self.d,dict(text='撤销'))
        self.assertEqual(self.d['plan'],before)
        sd.propose(self.p,self.d,dict(text='恢复'))
        self.assertEqual(len(self.d['plan']),4)

    def test_discard(self):
        self.draft('第一句\r\n第二句\r\n\r\n第三句\n第四句')
        self.assertEqual(self.d['pending']['plan'][-1]['chapter'],2)
        sd.confirm(self.p,self.d,self.d['pending'],'discard')
        self.assertEqual(self.d['plan'],[])

    def test_invalid_is_atomic(self):
        for body in ['一\n二\n\n孤句','一\n'+'字'*49,'依据第3行\n一\n二']:
            with self.assertRaises(ValueError):self.draft(body)
            self.assertNotIn('pending',self.d)
            self.assertEqual(self.d['dialog'],[])


class VoiceProgress(unittest.TestCase):
    def test_stop_after_batch(self):
        def batch(p, rows):
            status=sd.model_progress('book')
            self.assertEqual(status['total'],49)
            if status['done']==24:sd.cancel('book')
        with patch('narration_local.prepare_long',side_effect=batch) as run:
            with self.assertRaisesRegex(ValueError,'interrupted'):
                sd.prepare_voice('book',None,[{}]*49)
        self.assertEqual(run.call_count,2)
        self.assertEqual(sd.model_progress('book'),{})

    def test_error_position_is_absolute(self):
        with patch('narration_local.prepare_long',side_effect=[None,ValueError('bad')]):
            with self.assertRaisesRegex(ValueError,'narration 25-29'):
                sd.prepare_voice('book',None,[{}]*29)
        self.assertNotIn('book',sd.ACTIVE)


class Reading(unittest.TestCase):
    def test_year_and_foreign_name_without_caption_rewrite(self):
        from narration_local import phonemes
        source='二〇二三年，AI 和 ChatGPT。'
        self.assertEqual(phonemes(lambda t:(t,None),source),'二零二三年，人工智能 和  ʧæt ʤiː piː tiː 。')
        self.assertEqual(phonemes(lambda t:(t,None),'RAIL'),'RAIL')

class Comparison(unittest.TestCase):
    def test_chart_requires_matching_bound_time_claim(self):
        import hashlib
        for source,ok in [('平均用时下降40%',True),('平均时间减少四成',True),
                          ('平均用时下降30%',False),('平均用时没有下降40%',False),
                          ('通过率增加40%',False)]:
            row=dict(label='能用聊天工具的那组，完成任务平均少花了四成时间。',scene='stopwatch',
                     references=['b0'],sources=[hashlib.sha256(source.encode()).hexdigest()])
            doc=dict(mode='knowledge',brief=source,plan=[row])
            if ok:sd.check_scene_sources(doc)
            else:
                with self.assertRaisesRegex(ValueError,'evidence'):sd.check_scene_sources(doc)

class ImageProgress(unittest.TestCase):
    def test_report_completed_groups_and_stop(self):
        def draw(dest,title,labels):
            for i in range(len(labels)):
                path=dest/f'{i}.jpg'
                path.touch()
                yield path
        def stop(count):
            self.assertEqual(count,2)
            raise ValueError('interrupted')
        rows=[dict(chapter=i//2,label=str(i)) for i in range(4)]
        with tempfile.TemporaryDirectory() as folder, patch('idea_frames.draw',side_effect=draw):
            with self.assertRaisesRegex(ValueError,'interrupted'):
                sd.chapter_frames(Path(folder),'题目',rows,stop)
            self.assertEqual(len(list(Path(folder).glob('*.jpg'))),2)


class PosterReuse(unittest.TestCase):
    def test_unchanged_groups_only(self):
        import idea_frames
        with tempfile.TemporaryDirectory() as tmp:
            project=Path(tmp).resolve()
            def render(name,plan,previous=None):
                folder=project/name/'frames'
                folder.mkdir(parents=True)
                groups={}
                files=sd.chapter_frames(folder,'题目',plan,previous=previous,groups=groups)
                return [sd.fc.sha(f) for f in files],dict(source=name+'/work/cut-0123456789',paperGroups=groups)
            rows=[dict(chapter=i//2+1,label='第%d句'%i) for i in range(4)]
            initial,v=render('idea-11111111',rows)
            with patch.object(idea_frames,'draw',wraps=idea_frames.draw) as draw:
                moved,_=render('idea-22222222',rows[2:]+rows[:2],v)
                self.assertEqual(moved,initial[2:]+initial[:2])
                draw.assert_not_called()
                changed,_=render('idea-33333333',rows[:3]+[dict(rows[-1],label='另一句')],v)
                self.assertEqual(draw.call_count,1)
                self.assertEqual(changed[:2],initial[:2])
                self.assertNotEqual(changed[-1],initial[-1])
                (project/'idea-11111111/frames/idea-001.jpg').write_bytes(b'bad')
                fixed,_=render('idea-44444444',rows,v)
                self.assertEqual(draw.call_count,2)
                self.assertEqual(fixed,initial)
                with patch.object(idea_frames,'PAPER_SOURCE','changed'):
                    render('idea-55555555',rows,v)
                self.assertEqual(draw.call_count,4)
                fresh=project/'idea-22222222/frames/idea-003.jpg'
                fresh.unlink()
                fresh.symlink_to(project/'idea-11111111/frames/idea-002.jpg')
                import picture_reuse as pr
                key=pr.poster_key(pr.poster_renderer(),'题目',[r['label'] for r in rows[:2]])
                linked=dict(source='idea-22222222/work/cut-0123456789',
                            paperGroups={key:[3,[initial[1],initial[1]]]})
                self.assertIsNone(pr.poster_group(project,linked,key,2))
                linked['source']='../idea-22222222/work/cut-0123456789'
                self.assertIsNone(pr.poster_group(project,linked,key,2))
