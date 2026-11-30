import {it,expect} from 'vitest';
import {mkdtemp,mkdir,symlink,rm,lstat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {personalDeliveryRoot} from '../../../src/host/agent-driven/personal-delivery-root.js';
it('keeps the default store, separates an operator media root and refuses protected/relative/aliased placement without creating it',async()=>{
 const root=await mkdtemp(join(tmpdir(),'narralens-delivery-root-'));
 try{
  const protectedRoot=join(root,'inputs');await mkdir(protectedRoot);
  expect(personalDeliveryRoot(undefined,join(root,'default'),[protectedRoot])).toBe(join(root,'default'));
  const output=join(root,'media');expect(personalDeliveryRoot(output,join(root,'default'),[protectedRoot])).toBe(output);await expect(lstat(output)).rejects.toMatchObject({code:'ENOENT'});
  for(const bad of ['relative',root,protectedRoot,join(protectedRoot,'child')])expect(()=>personalDeliveryRoot(bad,output,[protectedRoot])).toThrow();
  await symlink(protectedRoot,join(root,'alias'));
  expect(()=>personalDeliveryRoot(join(root,'alias','child'),output,[protectedRoot])).toThrow();
 }finally{await rm(root,{recursive:true});}
});

it('rejects real DrvFS case aliases, future case aliases and filesystem roots',async()=>{
 const root=await mkdtemp('/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/var/v1-personal/root-case-test-');
 try{
  const input=join(root,'Inputs');await mkdir(input);
  const alias=join(root,'INPUTS');const {stat}=await import('node:fs/promises');
  const [a,b]=await Promise.all([stat(input,{bigint:true}),stat(alias,{bigint:true})]);expect([a.dev,a.ino]).toEqual([b.dev,b.ino]);
  expect(()=>personalDeliveryRoot(join(alias,'new-output'),join(root,'default'),[input])).toThrow();
  expect(()=>personalDeliveryRoot(alias,join(root,'default'),[join(input,'future-child')])).toThrow();
  expect(()=>personalDeliveryRoot(join(alias,'FUTURE'),join(root,'default'),[join(input,'future')])).toThrow();
  for(const bad of ['/','/mnt/c'])expect(()=>personalDeliveryRoot(bad,join(root,'default'),[input])).toThrow();
 }finally{await rm(root,{recursive:true});}
});
