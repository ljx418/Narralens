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
