import {it,expect} from 'vitest';
import {authorizationTtlForTemplate,renderTimeoutForTemplate} from '../../../src/host/creative/research-execution-budget.js';
it('keeps short and missing-run render limits while allowing a bounded research encode inside a new grant',()=>{
 for(const template of ['local-short-film','personal-short-film','unknown']){
  expect(renderTimeoutForTemplate(template)).toBe(1800000);
  expect(authorizationTtlForTemplate(template)).toBe(3600);
 }
 expect(renderTimeoutForTemplate(undefined)).toBe(1800000);
 expect(renderTimeoutForTemplate('personal-research-film')).toBe(10800000);
 expect(authorizationTtlForTemplate('personal-research-film')).toBe(28800);
 expect(renderTimeoutForTemplate('personal-research-film')).toBeLessThan(authorizationTtlForTemplate('personal-research-film')*1000);
});
it('retains explicit executor/test budgets rather than silently widening them',()=>{
 expect(renderTimeoutForTemplate('personal-research-film',500)).toBe(500);
 expect(authorizationTtlForTemplate('personal-research-film',60)).toBe(60);
});
