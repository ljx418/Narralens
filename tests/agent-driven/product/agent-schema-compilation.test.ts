import { it } from 'vitest';
import schema from '../../../contracts/agent-driven-a.schema.json' with {type:'json'};
import { validateAgentDefinition,AgentContractError } from '../../../src/contracts/agent-driven-validator.js';
/** Compile ALL Host definitions before heavy media work. A schema compile failure
 * is different from rejecting invalid data; this is not business acceptance. */
it('compiles every current Host definition using the actual strict runtime validator',()=>{
 for(const definition of Object.keys(schema.$defs)){
  try{validateAgentDefinition(definition,undefined);}
  catch(error){if(!(error instanceof AgentContractError))throw error;}
 }
});
