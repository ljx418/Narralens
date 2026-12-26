import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
from album import route,session,propose,refresh
import folder_cut as fc


class Album(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.w=Path(tmp.name)/'edit'
        self.w.mkdir()
        src=self.w.parent/'raw'
        src.mkdir()
        fc.write(self.w/'grant.json',dict(root=str(src),account='demo',scope='local-preview',
                                         evidence='test',audio=True))
        for i in range(2):
            (src/f'{i}.mp4').write_bytes(bytes([i]))
        with patch.object(fc,'probe',return_value=dict(status='keep',start=1,end=6,sound=True)):
            fc.scan(self.w)
        self.album=dict(account='demo',series='show',route=route('food'),
                        session=session(self.w,'food','show'),
                        media=[dict(id=str(i),ref=ref,first=30,last=180,photo=False)
                               for i,ref in enumerate(fc.catalog(self.w)[2])])

    def plan(self,notes,**kw):
        doc=dict(account='demo',session=self.album['session'],format='narralens.reaction@1',notes=notes)
        return propose(self.w,self.album,{**doc,**kw})

    def test_dispatch(self):
        r=route('travel',{'chart':'knowledge'})
        self.assertFalse(r['sections']['chart']['album'])
        self.assertEqual(r['default']['charts'],'off')
        self.assertEqual(route('walk')['default']['narration'],'off')
        for m in ['script','music','talking','knowledge']:
            self.assertFalse(route(m)['default']['album'])

    def test_reaction(self):
        n=dict(media='0',decision='anchor',text='private')
        a=self.plan([n])
        b=self.plan([{**n,'media':'1'}])
        self.assertNotEqual(a['shots'][0]['ref'],b['shots'][0]['ref'])
        self.assertNotIn('private',str(a))
        self.assertEqual(a,self.plan([n]))
        self.assertTrue(self.plan([{**n,'decision':'silent'}])['shots'][0]['mute'])
        for notes in [[],[dict(n,revoked=True)],[dict(n,removed=True)],[dict(n,decision='note')],
                      [n,dict(n,decision='exclude')],[dict(n,**{'from':10})]]:
            with self.assertRaises(ValueError):self.plan(notes)
        for kw in [dict(account='other'),dict(session=session(self.w,'food','other'))]:
            with self.assertRaises(ValueError):self.plan([n],**kw)

    def test_withdraw(self):
        notes=dict(format='narralens.reaction@1',account='demo',session=self.album['session'],
                   notes=[dict(media='0',decision='anchor')])
        edit=self.plan(notes['notes'])
        edit.update(refresh(self.w,self.album,notes))
        fc.check(self.w,edit)
        fc.write(self.w/'first.json',edit)
        notes['notes'][0]['revoked']=True
        refresh(self.w,self.album,notes)
        with self.assertRaises(ValueError):fc.check(self.w,edit)
        self.assertEqual(fc.read(self.w/('current-'+self.album['session']+'.json'))['stale'],['first.json'])
