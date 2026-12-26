import unittest
from visual_style import resolve, STYLES


class StyleTest(unittest.TestCase):
    def test_all_and_patch(self):
        for key in STYLES:
            a = resolve("studio",key,"try")
            b = resolve("studio",None,"slow",a,beats=[4,4,4,4])
            self.assertEqual(a["settings"]["palette"], b["settings"]["palette"])
            self.assertEqual(len(a["history"]),1)
            self.assertEqual(len(b["history"]),2)
            self.assertNotEqual(a["settings"]["beats"], b["settings"]["beats"])
            with self.assertRaises(ValueError):
                resolve("other",None,"reuse",a)

    def test_invalid(self):
        for kw in [dict(layout='bad'),dict(texture='bad'),dict(palette=['#abc']*4),
                   dict(beats=[1,1,0,3]),dict(beats=[1,1,1]),dict(transition='bad')]:
            with self.assertRaises(ValueError):
                resolve("studio","paper","test",**kw)

    def test_scope_and_restore(self):
        from visual_style import revision
        def edit(parent,scope,path,**kw):
            return revision('studio',None,'反馈',parent,scope,path,**kw)
        for origin in ('simulation','inference','creator'):
            with self.assertRaises(ValueError):
                revision('studio','paper','试剪',scope='series',path='z',origin=origin)
        a=revision('studio','paper','确认',scope='series',path='z',origin='creator',
                   confirmed=True,character='sparrow')
        b=edit(a,'work','z/w',origin='constraint',sound='原声')
        c=edit(b,'chapter','z/w/1',camera='low')
        d=edit(c,'shot','z/w/1/2',character='off')
        self.assertEqual(c['direction']['character'],'sparrow')
        self.assertEqual(d['direction'],dict(character='off',camera='low'))
        with self.assertRaises(ValueError):edit(d,'shot','z/w/1/2',sound='配乐')
        with self.assertRaises(ValueError):edit(b,'work','z/x')
        with self.assertRaises(ValueError):edit(a,'work','other/w')
        with self.assertRaises(ValueError):revision('other',None,'复用',a,path='z/w')

    def test_legacy_and_placement(self):
        from visual_style import revision
        a=revision('studio','rain','keep')
        self.assertEqual(revision('studio',None,'edit',a)['scope'],'candidate')
        with self.assertRaises(ValueError):
            revision('studio',None,'promote',a,'account',origin='creator',confirmed=True)
        with self.assertRaises(ValueError):
            revision('studio','rain','test',scope='shot',path='s/w/../id')
