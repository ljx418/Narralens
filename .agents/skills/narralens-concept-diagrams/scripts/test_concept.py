#!/usr/bin/env python3
import copy
import json
import unittest
from pathlib import Path
from concept import compile_source

BASE=json.loads((Path(__file__).resolve().parent.parent/'examples/capacity-to-outcome.json').read_text())
class SemanticSafety(unittest.TestCase):
    def test_converging_inputs(self):
        s=copy.deepcopy(BASE)
        s['nodes'].append({'id':'equipment','lane':'capacity','col':0,'label':'设备条件','detail':'另一条输入，不是产量推导出来'})
        s['relations'].append({'id':'extra','from':'equipment','to':'outcome','kind':'condition','label':'也需考虑','epistemic':'illustrative','source_ids':[]})
        s['steps'][-1]['show']+=['equipment','extra']
        self.assertEqual(len(compile_source(s)[0]['nodes']),5)
    def test_real_source(self):
        wf,story=compile_source(BASE)
        self.assertEqual(len(wf['edges']),3)
        self.assertEqual(story['timing'],'SEMANTIC_ORDER_ONLY_NOT_VIDEO_FRAMES')
        self.assertEqual(story['relations'],BASE['relations'])
    def rejects(self,edit):
        s=copy.deepcopy(BASE);edit(s)
        with self.assertRaises(ValueError): compile_source(s)
    def test_unverified_cause(self): self.rejects(lambda s:s['relations'][0].update(kind='causal'))
    def test_fake_evidence(self): self.rejects(lambda s:s['relations'][0].update(epistemic='evidenced'))
    def test_unknown_source(self): self.rejects(lambda s:s['relations'][0].update(source_ids=['invented']))
    def test_edge_reveal_too_early(self): self.rejects(lambda s:s['steps'][0].update(show=['r1','production']))
    def test_unrevealed_edge(self): self.rejects(lambda s:s['steps'][1]['show'].remove('r1'))
    def test_duplicate_node(self): self.rejects(lambda s:s['nodes'].append(copy.deepcopy(s['nodes'][0])))
    def test_missing_condition(self): self.rejects(lambda s:s.update(boundaries=[]))
    def test_broken_path(self): self.rejects(lambda s:s.update(main_path=['outcome','production']))
    def test_fake_timing(self): self.rejects(lambda s:s['steps'][0].update(frame=0))
    def test_mixed_timing(self):
        def edit(s): s['narration']['audio_sha256']='a'*64;s['steps'][0]['frame']=0
        self.rejects(edit)
    def test_zero_or_boolean_timing(self):
        for val in [True,-1,0.5]:
            def edit(s):
                s['narration']['audio_sha256']='a'*64
                for i,step in enumerate(s['steps']): step['frame']=i*30
                s['steps'][0]['frame']=val
            self.rejects(edit)
    def test_same_frames(self):
        def edit(s):
            s['narration']['audio_sha256']='a'*64
            for step in s['steps']: step['frame']=0
        self.rejects(edit)
    def test_unknown_payload(self): self.rejects(lambda s:s.update(renderer='remotion'))
    def test_measured_timing(self):
        s=copy.deepcopy(BASE);s['narration']['audio_sha256']='a'*64
        for i,step in enumerate(s['steps']):step['frame']=i*90
        self.assertEqual(compile_source(s)[1]['timing'],'AUDIO_ANCHORED')

if __name__=='__main__':unittest.main()
