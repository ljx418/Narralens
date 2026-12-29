import tempfile
import unittest
from pathlib import Path

import studio_director as sd
import recipe_session as recipes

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
