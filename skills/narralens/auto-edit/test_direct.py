"""Synthetic boundary tests for the local single-operator path."""
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from direct import check
from style_cut import write
from bind_research import digest, bind


class SoloTest(unittest.TestCase):
    def setUp(self):
        self.b = {'intent':{}, 'draft':{'outline':[{}]}}
        self.p = dict(account={'id':'room'}, assets=[dict(id='a',platform='local',
                      rights='本机试剪',source_seconds=[0,3])], shots=[dict(id='one',
                      chapter=1, materials=[], picture='shot', sound='location',
                      asset_ids=['a'], seconds=3)])
        self.local = dict(account=dict(id='room'), collection='food',
                          slots={'a':dict(slot=1,offset=0,frames=90,mute=False)})
        for f in ['validate_brief','validate_production']:
            mock = patch('research_pack.'+f)
            mock.start()
            self.addCleanup(mock.stop)

    def rejected(self, error):
        self.local.update(reviewed_digest=digest([self.b,self.p]))
        with self.assertRaisesRegex(ValueError,error):
            bind(self.b,self.p,self.local)

    def test_check_returns_actual_account(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            write(p/'narralens-brief.json',self.b)
            write(p/'production.json',self.p)
            write(p/'binding.json',self.local)
            with patch('direct.bind',return_value=({'account':self.p['account']},[{'frames':90}])):
                result=check(p,p/'binding.json')
                self.assertEqual((result['account'],result['frames']),('room',90))

    def test_wrong_channel(self):
        self.local['account']['id']='second'
        self.rejected('account')

    def test_changed_claim(self):
        self.local.update(reviewed_digest=digest([self.b,self.p]))
        self.b['intent']['takeaway']='changed'
        with self.assertRaisesRegex(ValueError,'changed research'):
            bind(self.b,self.p,self.local)

    def test_missing_rights(self):
        self.p['assets'][0]['rights']='待核'
        self.rejected('external lead')

    def test_link_not_clip(self):
        self.p['assets'][0]['url']='https://example.org/watch'
        self.rejected('external lead')

    def test_wrong_duration(self):
        self.local['slots']['a']['frames']=91
        self.rejected('duration')

    def test_old_json_without_shots(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)
            write(p/'narralens-brief.json',self.b)
            with self.assertRaises(FileNotFoundError):
                check(p,p/'binding.json')
