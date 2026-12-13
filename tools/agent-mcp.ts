/** Same MCP facade, using private runtime discovery and refreshed credentials per request. */
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {createHostApplicationPorts,createHostAdjunctPorts,HostCallError} from '../src/mcp/host-application-ports.js';
import {createMcpServer} from '../src/mcp/mcp-server.js';
import {LOCAL_ASSET_INVENTORY_HOST_ROUTE,localAssetInventoryResource} from '../src/mcp/asset-inventory-resource.js';
import {isWorkflowRouteOperation,validateWorkflowRouteInput,validateWorkflowRouteOutput,WORKFLOW_ROUTE_OPERATIONS,WORKFLOW_ROUTE_PATH} from '../src/contracts/workflow-route-contract.js';
import {runtimeRoot,readRuntimeConnection} from '../src/host/agent-driven/owned-runtime.js';
async function main(){
 const args=process.argv.slice(2);if(args.length!==2||args[0]!=='--root')throw new Error('INVALID_RUNTIME_ROOT');
 const root=runtimeRoot(args[1]!),connection=readRuntimeConnection(root);if(!connection)throw new Error('INSTANCE_NOT_READY');
 const options={baseUrl:connection.origin,headers:()=>{
  try{const current=readRuntimeConnection(root);
   if(!current||current.instance_id!==connection.instance_id||current.generation!==connection.generation||current.origin!==connection.origin)throw new Error('RECONNECT_REPLACED_INSTANCE');
   return {Authorization:'Bearer '+current.token};
  }catch{throw new HostCallError({schema_version:'agent.v1',correlation_id:'private-runtime-connection',code:'UNAUTHORIZED',http_status:401,message:'运行实例或凭据已更新，请重新连接',retryable:false,next_actions:['reconnect_authorized_instance']});}
 }};
 const ports=createHostApplicationPorts(options);
 const adjunct=createHostAdjunctPorts(options,[LOCAL_ASSET_INVENTORY_HOST_ROUTE]);
 // The same reviewed workflow-route contract the legacy stdio entry uses: the operation
 // table, the path and both validators come from the contract, nothing is copied here.
 // `workflow.route.publish` carries no tool name, so it stays a workbench trusted action.
 const workflowRoutePorts=createHostAdjunctPorts(options,Object.keys(WORKFLOW_ROUTE_OPERATIONS).filter(isWorkflowRouteOperation)
  .filter(id=>WORKFLOW_ROUTE_OPERATIONS[id].tool!==null).map(id=>({id,method:'POST' as const,path:WORKFLOW_ROUTE_PATH+WORKFLOW_ROUTE_OPERATIONS[id].name,
   output:id==='workflow.route.prepare'?'WorkflowRun':'WorkflowRouteVersion',
   validateInput:(input:unknown)=>{validateWorkflowRouteInput(id,input);},
   validateOutput:(output:unknown)=>validateWorkflowRouteOutput(id,output)})));
 const server=createMcpServer({ports,workflowRoutePorts,adjunctResources:[localAssetInventoryResource({read:input=>adjunct[LOCAL_ASSET_INVENTORY_HOST_ROUTE.id]!(input)})]});
 for(const signal of ['SIGINT','SIGTERM'] as const)process.on(signal,()=>{void server.close().finally(()=>process.exit(0));});
 await server.connect(new StdioServerTransport());
}
void main().catch(()=>{process.stderr.write('NARRALENS_MCP_RUNTIME_UNAVAILABLE\n');process.exitCode=1;});
