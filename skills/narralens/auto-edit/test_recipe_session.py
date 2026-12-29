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
        recipes.handle(doc,'把已采用的决定提炼成配方')
        out=recipes.handle(doc,'给所有作品安装配方 c1')
        self.assertIn('已拒绝',out['message'])
        self.assertNotIn('已记录反馈',out['message'])
        self.assertEqual(doc['recipeBook']['recipes'],{})


class Undo(unittest.TestCase):
    """配方域撤销：整句触发，编号不回退，不重新启用已撤权的配方。"""

    def prepared(self):
        doc=dict(id='a1b2c3d4e5f6',mode='knowledge',brief='观点',
                 plan=[dict(label='邮件',start=0,end=4,mute=True)],revision='one',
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


if __name__=='__main__':
    unittest.main()
