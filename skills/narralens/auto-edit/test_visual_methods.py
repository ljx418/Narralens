import unittest
from pathlib import Path
from unittest.mock import patch
import recipe_session as recipes
import studio_director as director
from visual_methods import DRAWINGS, BY_METHOD, STYLE_SENTENCE, RULES


class Boundaries(unittest.TestCase):
    def test_static_run_does_not_confuse_recipe_and_composition(self):
        from visual_methods import chapter_review
        rows=[dict(start=0,end=4,chapter=i,references=['b0'],sources=['hash'])
              for i in [1,1,2,3,3,3,4,5,5]]
        for r in rows[3:6]:r['scene']='commute'
        msg=chapter_review(rows,[1])
        self.assertIn('来源已变',msg)
        self.assertIn('第1至2章 · 预计12.0秒',msg)
        self.assertIn('第4至5章 · 预计12.0秒',msg)
        self.assertIn('窗外列车',msg)
        self.assertNotIn('画法相同',msg)
        self.assertIn('共4章',msg)

    def test_adapters(self):
        self.assertEqual(len(DRAWINGS),len(BY_METHOD))
        for label, method in DRAWINGS.items():
            self.assertIn(method, RULES)
            self.assertEqual(STYLE_SENTENCE.fullmatch('第1章改用'+label)[2],label)
            self.assertTrue(Path(__file__).with_name(method+'-scene.js').is_file())

    def test_no_partial_book(self):
        doc={'id':'demo','dialog':None}
        self.assertIn('损坏',recipes.handle(doc,'查看配方')['message'])
        self.assertNotIn('recipeBook',doc)

    def test_no_spawn_on_missing_model(self):
        with patch.object(director,'PROCESS',None), patch.object(director,'model_env',return_value={'NARRALENS_GGUF':str(Path(__file__).parent)}), patch.object(director.sp,'Popen') as spawn:
            with self.assertRaisesRegex(ValueError,'model unavailable'):
                director.prepare_model()
            spawn.assert_not_called()

    def test_review_and_recipe_flow(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            doc=dict(id='demo',mode='knowledge',brief='论据',revision='one',dialog=[],
                     plan=[dict(label=str(i),start=0,end=3,mute=True,chapter=i) for i in [1,1,1,2]])
            def send(text):
                return director.propose(Path(tmp),doc,dict(text=text,preview=True))['message']
            self.assertIn('井底木简',send('找画法 里耶'))
            self.assertIn('出土原物',send('预览画法 井底木简'))
            self.assertIn('反例',send('检查长片'))
            send('第1章改用井底木简')
            self.assertNotIn('scene',doc['plan'][0])
            director.confirm(Path(tmp),doc,doc['pending'],'apply')
            self.assertIn('c1',send('把已采用的决定提炼成配方'))
            send('确认安装 c1')
            send('第2章试用配方 r1')
            self.assertEqual(doc['pending']['plan'][3]['scene'],'bamboo')
            director.confirm(Path(tmp),doc,doc['pending'],'apply')
            director.change(doc,'undo')
            self.assertNotIn('scene',doc['plan'][3])
            send('禁用 r1')
            self.assertIn('已启用',send('第2章试用配方 r1'))
            self.assertFalse(doc.get('pending'))

    def test_public_boundary(self):
        from public_director import public_request
        for text in ['确认安装 c1','第2章试用配方 r1','找画法','检查长片']:
            with self.assertRaisesRegex(ValueError,'public scope'):
                public_request(dict(provider='codex',approvedPublic=True,publicPrompt=text))

    def test_transfer_no_private_fields_or_implicit_install(self):
        source=dict(id='origin',mode='knowledge',recipeBook=dict(project='origin',recipes={
            'r1':dict(id='r1',method='keys',scope='work',status='active',version=recipes.drawing_version('keys'),purpose='PRIVATE')}))
        target=dict(id='target',mode='knowledge',dialog=[])
        _,response=director.drawing_request(source,'取出画法 r1')
        command=recipes.transfer_command('剪纸夜班')
        self.assertIn(command,response['message'])
        self.assertNotIn('PRIVATE',response['message'])
        for tampered in (command.replace('夜班','夜班/'),command[:-1]+('a' if command[-1]!='a' else 'b')):
            recipes.handle(target,tampered)
            self.assertNotIn('recipeBook',target)
        self.assertIn('导入候选 c1',recipes.handle(target,command)['message'])
        self.assertFalse(recipes.context(target))
        self.assertIn('非职场',recipes.handle(target,'预览 c1')['message'])
        recipes.handle(target,'确认安装 c1')
        self.assertTrue(recipes.context(target))
        self.assertNotIn('PRIVATE',str(target))
        self.assertEqual(target['recipeBook']['project'],'target')

    def test_imported_recipe_changed_after_install(self):
        doc=dict(id='work',mode='knowledge',dialog=[])
        def send(text):return recipes.handle(doc,text)['message']
        send(recipes.transfer_command('窗外列车'))
        send('确认安装 c1')
        self.assertTrue(recipes.context(doc))
        with patch.object(recipes,'drawing_version',return_value='a'*16):
            self.assertFalse(recipes.context(doc))
            self.assertNotIn('已启用',send('查看配方'))
            self.assertIn('不能试用',send('试用 r1'))
            for cmd in ('第1章试用配方 r1','取出画法 r1'):
                self.assertIn('检查配方 r1',director.drawing_request(doc,cmd)[1]['message'])
            self.assertIn('c2',send('检查配方 r1'))
            self.assertIn('c2',send('检查配方 r1'))
        with patch.object(recipes,'drawing_version',return_value='b'*16):
            self.assertIn('未安装',send('确认安装 c2'))
            self.assertIn('c3',send('检查配方 r1'))
            self.assertIn('已更新',send('更新 r1'))
            self.assertTrue(recipes.context(doc))
            self.assertIn('c2',doc['recipeBook']['candidates'])
            self.assertNotIn('c3',doc['recipeBook']['candidates'])
            self.assertIn('已回滚',send('回滚 r1'))
            self.assertFalse(recipes.context(doc))
        self.assertTrue(recipes.context(doc))
        send('禁用 r1')
        self.assertIn('需要本作品',send('检查配方 r1'))
        self.assertFalse(recipes.context(doc))

    def test_old_local_recipe_uses_recorded_scene(self):
        row=dict(id='r1',source='本作品已采用 R1',method='door',scope='work',
                 status='active',purpose='门口',version='1')
        shot=dict(chapter=1,scene='door',sceneVersion='a'*64)
        turn=dict(user='第1章改用门口余光',plan=[shot],state='apply',engine='local-command')
        doc=dict(id='a',mode='knowledge',dialog=[turn],plan=[shot],
                 recipeBook=dict(project='a',recipes=dict(r1=row)))
        self.assertFalse(recipes.context(doc))
        self.assertFalse(recipes.adopted(doc))
        self.assertIn('c1',recipes.handle(doc,'检查配方 r1')['message'])
        self.assertFalse(recipes.context(doc))
        self.assertIn('已更新',recipes.handle(doc,'更新 r1')['message'])
        self.assertTrue(recipes.context(doc))
        self.assertEqual(shot['sceneVersion'],'a'*64)
        self.assertFalse(recipes.context(dict(doc,id='another')))

    def test_long_draft_last_shot_and_recovery(self):
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            doc=dict(id='demo',mode='knowledge',brief='公开演绎',revision='one',dialog=[],
                     plan=[dict(id='idea0',label='开场',start=0,end=4,mute=True)])
            def edit(text):
                director.propose(root,doc,dict(text=text,preview=True))
                director.confirm(root,doc,doc['pending'],'apply')
            # The boundary moved from two digits to three. Seed 997 shots directly
            # and reach the cap through the real append command.
            digest=director.evidence(doc)
            doc['plan']=[dict(id='idea%d'%i,label='第%d句'%(i+1),start=0,end=4,mute=True,
                              chapter=i//6+1,evidence=digest,references=[],origin='seed')
                         for i in range(997)]
            edit('追加我的旁白\n反例\n收束')
            self.assertEqual(len(doc['plan']),999)
            before=doc['plan']
            edit('第999镜改为谁决定省下的时间怎么用')
            self.assertEqual(doc['plan'][:-1],before[:-1])
            self.assertNotEqual(doc['plan'][-1],before[-1])
            director.change(doc,'undo')
            self.assertEqual(doc['plan'],before)
            with self.assertRaisesRegex(ValueError,'long draft'):
                edit('追加我的旁白\n超出\n拒绝')
            self.assertEqual(doc['plan'],before)
