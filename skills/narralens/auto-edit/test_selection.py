import unittest
from select_media import select

class Selection(unittest.TestCase):
    def setUp(self):
        self.row={'sample':'abc','duration':10}
        self.scan={'points':[dict(t=t,mean=120,std=50,sharp=100) for t in (0,1,5,9,9.95)],
                   'sample':'abc','image':False,'pair':False}

    def choice(self,action=None,**extra):
        return select(self.row,self.scan,dict(action=action,sample='abc',**extra) if action else None)

    def test_edges(self):
        for i in (0,-1): self.scan['points'][i].update(mean=0,std=0)
        v=self.choice()
        self.assertEqual((v['status'],v['start'],v['end']),('keep',0.5,9.475))
        self.assertEqual(self.choice('keep')['end'],10)
        self.assertEqual(self.choice('exclude')['status'],'exclude')
        self.assertEqual(self.choice('trim',start=2,end=8)['start'],2)

    def test_pair(self):
        self.scan.update(image=True,pair=True)
        self.assertEqual(self.choice()['status'],'review')
        self.assertEqual(self.choice('keep')['status'],'keep')
        with self.assertRaises(ValueError): self.choice('trim',start=0,end=1)

    def test_stale(self):
        self.row['sample']='changed'
        self.assertEqual(self.choice()['status'],'review')
        with self.assertRaises(ValueError): self.choice('keep')

    def test_unavailable(self):
        self.scan.update(points=[])
        with self.assertRaises(ValueError): self.choice('keep')

if __name__=='__main__': unittest.main()
