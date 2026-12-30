import unittest
import numpy as np
from singing_check import compare,excess


class SingingCheck(unittest.TestCase):
    def test_missing(self):
        r=compare(['半夜','三点我跑酷'],'三点我跑酷',list)
        self.assertEqual(r['distance'],2)
        self.assertEqual(r['anchors'],[[None,None],list(range(5))])

    def test_invalid(self):
        for heard in ('','请不吝点赞','兔'*60):
            self.assertIsNone(compare(['本喵要求并不高'],heard,list))

    def test_hold(self):
        a=np.ones(100)
        guide=(330*a,a)
        self.assertFalse(list(excess(guide,guide)))
        self.assertEqual(list(excess(guide,(330*a,a*(np.arange(100)<30)))),[(0,100,30)])
        self.assertEqual(list(excess(guide,(a*0,a*0))),[(0,100,None)])

    def test_pitch_break(self):
        a=np.ones(60)
        self.assertFalse(list(excess((np.repeat([330,440],30),a),(a*0,a*0))))
