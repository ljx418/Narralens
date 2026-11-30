import {it,expect} from 'vitest';
import {CreativeService} from '../../../src/host/creative/creative-service.js';
import {MemoryProductRepository} from './support/memory-repository.js';
import {BRIEF,RELAY_CALLER,TRUSTED_CALLER,OTHER_RELAY_CALLER,meta} from './support/fixtures.js';
it('returns only a real current, owner-bound, unexpired creation decision and never carries it to a new brief version',async()=>{
 let now=1796000000;const repository=new MemoryProductRepository(),service=new CreativeService({repository,now:()=>now});
 const intake=await service.putIntake({meta:meta('intake'),intake_id:null,base_version:0,brief:BRIEF},RELAY_CALLER);
 const decision=await service.confirmIntake({meta:meta('confirm'),intake_id:intake.intake_id,intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'},TRUSTED_CALLER);
 expect((await service.readIntake({intake_id:intake.intake_id},RELAY_CALLER)).creation_decision).toEqual(decision);
 await expect(service.readIntake({intake_id:intake.intake_id},OTHER_RELAY_CALLER)).rejects.toMatchObject({code:'NOT_FOUND'});
 now+=900;const expired=await service.readIntake({intake_id:intake.intake_id},RELAY_CALLER);expect(expired.creation_decision).toBeUndefined();expect(expired.next_actions).toContain('confirm_brief');expect(expired.next_actions).not.toContain('create_project');
 const renewed=await service.confirmIntake({meta:meta('renew'),intake_id:intake.intake_id,intake_version:intake.version,brief_sha256:intake.brief_sha256,choice:'confirm_brief'},TRUSTED_CALLER);
 expect((await service.readIntake({intake_id:intake.intake_id},RELAY_CALLER)).creation_decision).toEqual(renewed);
 const brief=structuredClone(BRIEF);brief.topic+='修改后的主题';
 const next=await service.putIntake({meta:meta('revise'),intake_id:intake.intake_id,base_version:1,brief},RELAY_CALLER);
 expect(next.confirmed).toBe(false);expect(next.creation_decision).toBeUndefined();
});
