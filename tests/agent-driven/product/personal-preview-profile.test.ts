import {it,expect} from 'vitest';
import {personalPreviewProfile} from '../../../src/host/agent-driven/personal-preview-profile.js';
it('chooses an exact review proxy without changing the source/final stage or distorting odd shapes',()=>{
 expect(personalPreviewProfile(1920,1080)).toEqual({width:960,height:540});
 expect(personalPreviewProfile(3840,2160)).toEqual({width:960,height:540});
 expect(personalPreviewProfile(320,180)).toEqual({width:320,height:180});
 const odd={width:1001,height:777};expect(personalPreviewProfile(odd.width,odd.height)).toEqual(odd);
});
