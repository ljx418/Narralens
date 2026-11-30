import {it,expect} from 'vitest';
import {nativeReadFailureDiagnostic} from '../../../src/host/agent-driven/native-read-diagnostic.js';
it('records bounded reader reasons without error messages, absolute paths or request secrets',()=>{
 const cause=Object.assign(new Error('Bearer private-request-token'),{code:'NATIVE_CLOSURE_CHANGED'});
 cause.stack='Error: private-request-token\n at read (/home/private/created-native-source-reader.ts:12:4)';
 const error=Object.assign(new AggregateError([cause],'/home/private/source.wav'),{code:'NATIVE_SOURCE_READER_UNCERTAIN'});
 const result=nativeReadFailureDiagnostic(error),text=JSON.stringify(result);
 expect(result.error_codes).toEqual(['NATIVE_SOURCE_READER_UNCERTAIN','NATIVE_CLOSURE_CHANGED']);
 expect(result.source_frames).toContain('created-native-source-reader.ts:12:4');
 for(const secret of ['private-request-token','/home/private','Bearer','source.wav'])expect(text).not.toContain(secret);
});
it('bounds cyclic causes and drops unstructured codes',()=>{
 const value={name:'Error',code:'/private/token',cause:null as unknown};value.cause=value;
 expect(nativeReadFailureDiagnostic(value)).toEqual({error_names:['Error'],error_codes:[],source_frames:[]});
});
it('retains the actual non-enumerable cleanup ledger reason without its private message',()=>{
 const error=Object.assign(new Error('private root'),{code:'NATIVE_SOURCE_READER_UNCERTAIN'});
 Object.defineProperty(error,'cleanup_errors',{value:[Object.assign(new Error('private handle /source.wav'),{code:'EBADF'})],enumerable:false});
 const result=nativeReadFailureDiagnostic(error);
 expect(result.error_codes).toEqual(['NATIVE_SOURCE_READER_UNCERTAIN','EBADF']);
 expect(JSON.stringify(result)).not.toMatch(/private|source\.wav/);
});
