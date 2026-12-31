"""配方会话的脱敏测试：只用合成作品，不读真实项目，不跑模型，不联网。"""
import copy
import tempfile
import unittest
from pathlib import Path

import folder_cut as fc
import studio_director as sd
import recipe_session as recipes


def adopted_turn(user, plan):
    """合成一轮已采用的本地命令记录，供 adopted() 提炼。"""
    return dict(user=user, answer='已应用', refs=[], engine='local-command', state='apply', plan=plan)


class Session(unittest.TestCase):
    def test_local_only(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)
            doc=dict(mode='knowledge',brief='观点',plan=[dict(label='邮件',start=0,end=4,mute=True)],revision='one',dialog=[])
            def say(text):return sd.propose(p,doc,dict(text=text,preview=True))
            say('第1章改用动态邮件')
            self.assertFalse(recipes.adopted(doc))
            sd.confirm(p,doc,doc['pending'],'apply')
            rev=doc['revision']
            say('把已采用的决定提炼成配方')
            say('预览 c1')
            self.assertFalse(recipes.context(doc))
            say('确认安装 c1')
            self.assertIn('邮件',''.join(recipes.context(doc)))
            self.assertFalse(recipes.context({}))
            say('不要禁用配方 r1')
            self.assertTrue(recipes.context(doc))
            say('禁用 r1')
            self.assertFalse(recipes.context(doc))
            self.assertEqual(doc['revision'],rev)
            self.assertIsNone(recipes.handle(doc,'预览刚才那段'))


class Reopen(unittest.TestCase):
    """经真实 project.json 写盘再读回：台账、编号与约束都必须保真。"""

    def doc(self):
        return dict(id='a1b2c3d4e5f6',mode='knowledge',brief='观点',
                    plan=[dict(label='邮件',start=0,end=4,mute=True)],revision='one',dialog=[])

    def test_reopen_keeps_book_and_numbers(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)
            doc=self.doc()
            sd.propose(p,doc,dict(text='第1章改用动态邮件',preview=True))
            sd.confirm(p,doc,doc['pending'],'apply')
            sd.propose(p,doc,dict(text='把已采用的决定提炼成配方',preview=True))
            sd.propose(p,doc,dict(text='确认安装 c1',preview=True))
            fc.write(p/'project.json',doc)
            reopened=fc.read(p/'project.json')
            book=reopened['recipeBook']
            self.assertEqual(book['project'],doc['id'])
            self.assertEqual(sorted(book['recipes']),['r1'])
            self.assertEqual(book['candidates'],{})
            self.assertEqual(book['candidate_seq'],1)
            self.assertTrue(recipes.context(reopened))
            self.assertIn('没有这个候选',recipes.handle(reopened,'确认安装 c1')['message'])
            self.assertEqual(sorted(reopened['recipeBook']['recipes']),['r1'])
            # 重开后再提炼，编号继续往后发，不回到 c1。
            reopened['dialog'].append(adopted_turn('去掉纸页拟音',[dict(label='纸页',start=0,end=4,mute=True)]))
            out=recipes.handle(reopened,'把已采用的决定提炼成配方')
            self.assertIn('c2',out['message'])
            self.assertEqual(sorted(reopened['recipeBook']['candidates']),['c2'])

    def test_legacy_book_does_not_reissue_numbers(self):
        doc=self.doc()
        doc['dialog'].append(adopted_turn('第1章改用动态邮件',
                                         [dict(label='邮件',start=0,end=4,mute=True,scene='mail')]))
        doc['plan']=[dict(label='邮件',start=0,end=4,mute=True,scene='mail')]
        doc['recipeBook']=dict(recipes={'r1':dict(id='r1',source='旧台账来源',version='1',purpose='旧用途',
                                                status='active',**{'from':'c3'})},candidates={},history={})
        out=recipes.handle(doc,'把已采用的决定提炼成配方')
        self.assertIn('c4',out['message'])
        self.assertEqual(sorted(doc['recipeBook']['candidates']),['c4'])
        self.assertEqual(doc['recipeBook']['candidate_seq'],4)
        self.assertEqual(doc['recipeBook']['project'],doc['id'])


class Isolation(unittest.TestCase):
    """台账归属与损坏：不跨作品带出约束，也不覆盖损坏的台账。"""

    def base(self, book):
        return dict(id='a1b2c3d4e5f6',mode='knowledge',brief='观点',plan=[],revision='',dialog=[],recipeBook=book)

    def test_same_project_different_account_cannot_reuse(self):
        doc=self.base({})
        doc['account']='editor_a'
        recipes.handle(doc,recipes.transfer_command('动态邮件'))
        recipes.handle(doc,'确认安装 c1')
        self.assertTrue(recipes.context(doc))
        self.assertIsNotNone(sd.drawing_request(doc,'第1章试用配方 r1')[0])
        for account in ['editor_b',None,{},'']:
            other=copy.deepcopy(doc)
            if account is None:other.pop('account')
            else:other['account']=account
            before=copy.deepcopy(other)
            self.assertEqual(recipes.context(other),[])
            for text in ['查看配方','撤销配方','禁用 r1']:
                self.assertIn('账号',recipes.handle(other,text)['message'])
            for text in ['第1章试用配方 r1','取出画法 r1']:
                self.assertIsNone(sd.drawing_request(other,text)[0])
            self.assertEqual(before,other)
        doc['recipeBook']['undo'][-1]['account']='editor_b'
        self.assertIn('账号',recipes.handle(doc,'撤销配方')['message'])
        self.assertTrue(recipes.context(doc))

    def test_foreign_book_is_refused(self):
        doc=self.base(dict(project='ffffffffffff',recipes={'r1':dict(id='r1',source='s',version='1',
                                                              purpose='p',status='active')}))
        before=copy.deepcopy(doc)
        out=recipes.handle(doc,'查看配方')
        self.assertIn('另一作品',out['message'])
        self.assertEqual(doc,before)
        self.assertEqual(recipes.context(doc),[])

    def test_unverifiable_book_is_refused(self):
        doc=self.base(dict(project='a1b2c3d4e5f6',recipes={}))
        doc.pop('id')
        before=copy.deepcopy(doc)
        self.assertIn('另一作品',recipes.handle(doc,'查看配方')['message'])
        self.assertEqual(doc,before)
        self.assertEqual(recipes.context(doc),[])

    def test_damaged_book_is_not_overwritten(self):
        doc=self.base(['损坏'])
        before=copy.deepcopy(doc)
        out=recipes.handle(doc,'查看配方')
        self.assertIn('损坏',out['message'])
        self.assertEqual(doc,before)

    def test_refusal_reason_reaches_the_user(self):
        doc=self.base({})
        doc['dialog'].append(adopted_turn('第1章改用动态邮件',
                                         [dict(label='邮件',start=0,end=4,mute=True,scene='mail')]))
        doc['plan']=[dict(label='邮件',start=0,end=4,mute=True,scene='mail')]
        recipes.handle(doc,'把已采用的决定提炼成配方')
        out=recipes.handle(doc,'给所有作品安装配方 c1')
        self.assertIn('已拒绝',out['message'])
        self.assertNotIn('已记录反馈',out['message'])
        self.assertEqual(doc['recipeBook']['recipes'],{})


class Undo(unittest.TestCase):
    """配方域撤销：整句触发，编号不回退，不重新启用已撤权的配方。"""

    def prepared(self):
        doc=dict(id='a1b2c3d4e5f6',mode='knowledge',brief='观点',
                 plan=[dict(label='邮件',start=0,end=4,mute=True,scene='mail')],revision='one',
                 dialog=[adopted_turn('第1章改用动态邮件',
                                      [dict(label='邮件',start=0,end=4,mute=True,scene='mail')])])
        recipes.handle(doc,'把已采用的决定提炼成配方')
        recipes.handle(doc,'确认安装 c1')
        return doc

    def test_undo_restores_book_without_reissuing_numbers(self):
        doc=self.prepared()
        self.assertTrue(recipes.context(doc))
        out=recipes.handle(doc,'撤销配方')
        self.assertIn('已撤销',out['message'])
        book=doc['recipeBook']
        self.assertEqual(book['recipes'],{})
        self.assertEqual(sorted(book['candidates']),['c1'])
        self.assertEqual(book['candidate_seq'],1)
        self.assertEqual(len(book['undo']),1)
        self.assertEqual(recipes.context(doc),[])
        # 再撤一步回到提炼之前，编号仍不回退，下一次提炼拿 c2。
        self.assertIn('已撤销',recipes.handle(doc,'撤销配方')['message'])
        self.assertEqual(doc['recipeBook'].get('candidates',{}),{})
        self.assertEqual(doc['recipeBook']['candidate_seq'],1)
        self.assertEqual(recipes.context(doc),[])
        self.assertIn('没有可撤销',recipes.handle(doc,'撤销配方')['message'])
        self.assertIn('c2',recipes.handle(doc,'把已采用的决定提炼成配方')['message'])

    def test_undo_needs_a_whole_sentence(self):
        doc=self.prepared()
        before=copy.deepcopy(doc)
        out=recipes.handle(doc,'撤销配方 r1')
        self.assertIn('整句',out['message'])
        self.assertEqual(doc,before)

    def test_undo_never_re_enables_a_disabled_recipe(self):
        doc=self.prepared()
        recipes.handle(doc,'禁用 r1')
        before=copy.deepcopy(doc)
        out=recipes.handle(doc,'撤销配方')
        self.assertIn('不会重新启用',out['message'])
        self.assertEqual(doc,before)
        self.assertEqual(recipes.context(doc),[])

    def test_undo_stack_survives_reopen(self):
        doc=self.prepared()
        recipes.handle(doc,'禁用 r1')
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)
            fc.write(p/'project.json',doc)
            reopened=fc.read(p/'project.json')
            self.assertEqual(len(reopened['recipeBook']['undo']),3)
            self.assertIn('不会重新启用',recipes.handle(reopened,'撤销配方')['message'])


class ForeignUndo(unittest.TestCase):
    def test_cannot_adopt_another_works_snapshot(self):
        import recipe_session
        doc=dict(id='my-work',recipeBook=dict(project='my-work',undo=[dict(project='other')]))
        result=recipe_session.handle(doc,'撤销配方')
        self.assertIn('另一作品',result['message'])
        self.assertEqual(doc['recipeBook']['project'],'my-work')


def work(plan, dialog):
    """合成本作品：当前分镜与对话记录分开给，便于分别制造撤权与损坏。"""
    return dict(id='a1b2c3d4e5f6',mode='knowledge',brief='观点',plan=plan,revision='one',dialog=dialog)


def shot(chapter, scene=None):
    row=dict(label='镜头',start=0,end=4,mute=True,chapter=chapter)
    if scene is not None:row['scene']=scene
    return row


def methods(doc):
    return sorted(d['method'] for d in recipes.adopted(doc))


class Drawings(unittest.TestCase):
    """已采用画法只按命令句指定的那一章提炼，四种内置画法都覆盖。"""

    NAMES=(('动态邮件','mail'),('时间账','time'),('历史图解','history'),('评论插画','review'))

    def test_every_builtin_drawing_is_extracted(self):
        for name,kind in self.NAMES:
            with self.subTest(name=name):
                plan=[shot(1,kind)]
                got=recipes.adopted(work(plan,[adopted_turn('第1章改用'+name,plan)]))
                self.assertEqual([d['method'] for d in got],[kind])
                self.assertEqual(got[0]['source'],'本作品已采用 R1')
                self.assertEqual(got[0]['id'],'d1')
                self.assertEqual(got[0]['version'],'1')
                self.assertTrue(got[0]['purpose'] and got[0]['trigger'] and got[0]['counter'])

    def test_uses_is_accepted_too(self):
        plan=[shot(1,'review')]
        self.assertEqual(methods(work(plan,[adopted_turn('第1章使用评论插画',plan)])),['review'])

    def test_only_the_named_chapter_counts(self):
        plan=[shot(1),shot(2,'time')]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第1章改用时间账',plan)])),[])
        self.assertEqual(methods(work(plan,[adopted_turn('第2章改用时间账',plan)])),['time'])

    def test_other_chapters_do_not_leak_into_mail(self):
        # 旧实现扫整份分镜，会把别的章的动态邮件当成本章已采用。
        plan=[shot(1),shot(2),shot(3,'mail')]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第1章改用动态邮件',plan)])),[])

    def test_partial_chapter_is_not_adopted(self):
        plan=[shot(2,'history'),shot(2)]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第2章改用历史图解',plan)])),[])

    def test_renumbering_tracks_shots_not_chapter_slot(self):
        group=[dict(shot(2,'time'),id='idea'+str(i),origin='draft1') for i in (2,3)]
        turns=[adopted_turn('第2章改用时间账',[shot(1),*group])]
        self.assertEqual(methods(work([dict(r,chapter=1) for r in group],turns)),['time'])
        for replacement in (group[:1],group[::-1],[dict(r,origin='draft2') for r in group]):
            self.assertEqual(methods(work(replacement,turns)),[])

    def test_missing_chapter_is_not_adopted(self):
        plan=[shot(1,'mail')]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第3章改用动态邮件',plan)])),[])

    def test_paper_drawing_is_not_a_recipe(self):
        plan=[shot(1)]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第1章改用纸面插画',plan)])),[])

    def test_trial_sentence_is_not_re_extracted(self):
        plan=[shot(1,'time')]
        self.assertEqual(recipes.adopted(work(plan,[adopted_turn('第1章试用配方 r1',plan)])),[])

    def test_latest_adoption_of_a_kind_wins(self):
        first=[shot(1,'mail')]
        second=[shot(1,'mail'),shot(2,'mail')]
        got=recipes.adopted(work(second,[adopted_turn('第1章改用动态邮件',first),
                                         adopted_turn('第2章改用动态邮件',second)]))
        self.assertEqual([d['method'] for d in got],['mail'])
        self.assertEqual(got[0]['source'],'本作品已采用 R2')

    def test_adopted_does_not_touch_the_work(self):
        plan=[shot(1,'time')]
        doc=work(plan,[adopted_turn('第1章改用时间账',plan)])
        before=copy.deepcopy(doc)
        recipes.adopted(doc)
        self.assertEqual(doc,before)


class Negation(unittest.TestCase):
    """否定、疑问或带尾巴的句子不是命令句：既不提炼，也不撤掉已有的采用。"""

    SENTENCES=('不要第1章改用动态邮件','第1章不改用动态邮件','第1章改用动态邮件吗',
               '第1章改用动态邮件吧','先把第1章改用动态邮件','第1章改用动态邮件和第2章改用时间账')

    def test_negated_sentences_are_not_adopted(self):
        for text in self.SENTENCES:
            with self.subTest(text=text):
                plan=[shot(1,'mail')]
                self.assertEqual(recipes.adopted(work(plan,[adopted_turn(text,plan)])),[])

    def test_negation_does_not_revoke_a_real_adoption(self):
        plan=[shot(1,'mail')]
        doc=work(plan,[adopted_turn('第1章改用动态邮件',plan),
                       adopted_turn('不要第1章改用时间账',[shot(1,'time')])])
        self.assertEqual(methods(doc),['mail'])


class Revoked(unittest.TestCase):
    """撤权：放弃、未确认、换画法、移除画法、分镜撤销或删章后都不再提炼。"""

    def mail_turn(self):
        plan=[shot(1,'mail')]
        return plan,adopted_turn('第1章改用动态邮件',plan)

    def test_discarded_turn_is_not_adopted(self):
        plan,turn=self.mail_turn(); turn['state']='discard'
        self.assertEqual(recipes.adopted(work(plan,[turn])),[])

    def test_pending_turn_is_not_adopted(self):
        plan,turn=self.mail_turn(); turn['state']='pending'
        self.assertEqual(recipes.adopted(work(plan,[turn])),[])

    def test_foreign_engine_is_not_adopted(self):
        plan,turn=self.mail_turn(); turn['engine']='minimax'
        self.assertEqual(recipes.adopted(work(plan,[turn])),[])

    def test_later_drawing_supersedes_the_same_chapter(self):
        first=[shot(1,'mail')]
        doc=work([shot(1,'time')],[adopted_turn('第1章改用动态邮件',first),
                                  adopted_turn('第1章改用时间账',[shot(1,'time')])])
        self.assertEqual(methods(doc),['time'])

    def test_paper_drawing_revokes_the_chapter(self):
        plan,turn=self.mail_turn()
        doc=work([shot(1)],[turn,adopted_turn('第1章改用纸面插画',[shot(1)])])
        self.assertEqual(recipes.adopted(doc),[])

    def test_plan_undo_revokes_without_any_dialog_record(self):
        plan,turn=self.mail_turn()
        doc=work(plan,[turn])
        self.assertEqual(methods(doc),['mail'])
        doc['history']=[[shot(1)]]
        sd.change(doc,'undo')
        self.assertEqual(recipes.adopted(doc),[])

    def test_deleted_chapter_revokes(self):
        plan,turn=self.mail_turn()
        self.assertEqual(recipes.adopted(work([shot(2)],[turn])),[])

    def test_revoked_chapter_does_not_block_another_chapter(self):
        first=[shot(1,'mail'),shot(2,'mail')]
        got=recipes.adopted(work([shot(1),shot(2,'mail')],
                                 [adopted_turn('第1章改用动态邮件',first),
                                  adopted_turn('第2章改用动态邮件',first)]))
        self.assertEqual([d['method'] for d in got],['mail'])
        self.assertEqual(got[0]['source'],'本作品已采用 R2')


class Damaged(unittest.TestCase):
    """损坏输入：不抛错，也不误提炼。"""

    def test_doc_and_dialog_shapes(self):
        for doc in (None,[],'作品',{},dict(plan=[shot(1,'mail')]),
                    dict(plan=[shot(1,'mail')],dialog='损坏'),
                    dict(plan=[shot(1,'mail')],dialog=[None])):
            with self.subTest(doc=doc):
                self.assertEqual(recipes.adopted(doc),[])

    def test_turn_shapes(self):
        plan=[shot(1,'mail')]
        good=adopted_turn('第1章改用动态邮件',plan)
        for turn in (None,'损坏',[good],dict(state='apply',engine='local-command',plan=plan),
                     dict(good,user=None),dict(good,user=1),dict(good,user=['第1章改用动态邮件']),
                     dict(good,plan='损坏'),dict(good,plan=[]),dict(good,plan=[None]),
                     dict(good,plan=[shot(1,'mail'),'损坏'])):
            with self.subTest(turn=turn):
                self.assertEqual(recipes.adopted(work(plan,[turn])),[])

    def test_chapter_shapes(self):
        for chapter in (True,False,'1',1.0,None,[1]):
            with self.subTest(chapter=chapter):
                row=dict(label='镜头',start=0,end=4,mute=True,chapter=chapter,scene='mail')
                self.assertEqual(recipes.adopted(work([row],[adopted_turn('第1章改用动态邮件',[row])])),[])

    def test_scene_shapes(self):
        for scene in (None,1,['mail'],{'mail':1},'Mail','MAIL','mail '):
            with self.subTest(scene=scene):
                row=dict(label='镜头',start=0,end=4,mute=True,chapter=1,scene=scene)
                self.assertEqual(recipes.adopted(work([row],[adopted_turn('第1章改用动态邮件',[row])])),[])

    def test_current_plan_shapes(self):
        plan=[shot(1,'mail')]
        turn=adopted_turn('第1章改用动态邮件',plan)
        for current in (None,'损坏',[],{1:2},[None],[['镜头']],[shot(1,'mail'),'损坏']):
            with self.subTest(current=current):
                self.assertEqual(recipes.adopted(work(current,[turn])),[])


class RealFlow(unittest.TestCase):
    """真实命令流程：命令句、章分组与提炼必须一致。"""

    def test_real_flow_extracts_the_named_chapter(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)
            doc=dict(mode='knowledge',brief='观点',
                     plan=[dict(label='甲',start=0,end=4,mute=True,chapter=1),
                           dict(label='乙',start=4,end=8,mute=True,chapter=2)],
                     revision='one',dialog=[])
            sd.propose(p,doc,dict(text='第2章改用历史图解',preview=True))
            sd.confirm(p,doc,doc['pending'],'apply')
            self.assertEqual(methods(doc),['history'])
            self.assertIn('c1',recipes.handle(doc,'把已采用的决定提炼成配方')['message'])
            recipes.handle(doc,'确认安装 c1')
            self.assertIn('历史图解',''.join(recipes.context(doc)))
            self.assertNotIn('动态邮件',''.join(recipes.context(doc)))


if __name__=='__main__':
    unittest.main()
