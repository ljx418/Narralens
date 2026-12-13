import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {SaxesParser} from 'saxes';
import type {ExplainerSvgGroup, ExplainerText} from '../../contracts/agent-driven-types.js';

/** Static XML/CSS only. No DOM execution, network, new renderer or project writes. */
type CssNode={type:string;name?:string;property?:string;value?:string|CssNode;prelude?:CssNode;block?:CssNode;important?:boolean;children?:{toArray():CssNode[]}};
type CssApi={parse(s:string,o?:Record<string,unknown>):CssNode;generate(n:CssNode):string;walk(n:CssNode,fn:(n:CssNode)=>void):void};
const css=createRequire(import.meta.url)('css-tree') as CssApi;
const NS='http://www.w3.org/2000/svg',XLINK='http://www.w3.org/1999/xlink';
const elements=new Set('svg g path text tspan rect line polyline polygon circle ellipse defs clipPath marker pattern use linearGradient radialGradient stop title desc style metadata mask'.split(' '));
const geometry=new Set('x y x1 y1 x2 y2 dx dy width height rx ry cx cy r fx fy fr offset d points viewBox preserveAspectRatio transform patternUnits patternContentUnits patternTransform markerWidth markerHeight markerUnits refX refY orient gradientUnits gradientTransform spreadMethod maskUnits maskContentUnits'.split(' '));
const properties=new Set('fill fill-opacity fill-rule stroke stroke-opacity stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity color font-family font-size font-weight font-style font-variant font-variant-numeric font-stretch letter-spacing word-spacing text-anchor dominant-baseline alignment-baseline baseline-shift white-space text-decoration vector-effect paint-order mask mask-type clip-path clip-rule marker-start marker-mid marker-end stop-color stop-opacity shape-rendering text-rendering display visibility overflow pointer-events width height min-width min-height max-width max-height background background-color'.split(' '));
const staticFunctions=new Set('var rgb rgba hsl hsla hwb lab lch oklab oklch color calc min max clamp'.split(' '));
// React 19 server output uses opaque IDs such as «R0»t. Every ID and reference
// is rewritten below to our ASCII namespace before it reaches a native page.
const ident=/^[a-zA-Z0-9_.:«»\-]{1,128}$/;
const cssId=(s:string):string=>s.replaceAll('.',String.raw`\.`);
const escape=(s:string):string=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const digest=(s:string):string=>createHash('sha256').update(s,'utf8').digest('hex');
const fail=():never=>{throw new Error('INVALID_EXPLAINER_SVG_SOURCE');};
const ensure=(v:unknown):void=>{if(!v)fail();};
const unescapeCss=(s:string):string=>s.replace(/\\([0-9a-fA-F]{1,6})(?:\r\n|[ \n\r\t\f])?|\\([^\n\r\f0-9a-fA-F])/g,(_s,h:string,c:string)=>h?String.fromCodePoint(parseInt(h,16)||0xfffd):c);
type Node={name:string;attributes:Map<string,string>;children:Array<Node|string>;parent?:Node};
/** A label the source itself declares, mapped into the scene's own centipixel canvas. */
export interface AdaptedExplainerLabel {
 /** The source's own reveal group that carries the label. */
 readonly group_id:string;
 /** The label text, exactly as the source writes it. */
 readonly text:string;
 /** The same label as an authored primitive of the existing contract. */
 readonly primitive:ExplainerText;
}
/** Static XML/CSS only. No DOM execution, network, new renderer or project writes. */
export interface AdaptedExplainerSourceOptions {
 /**
  * The source's own reveal groups whose label the scene authors itself. The source's own
  * copy of that one element is not drawn again, so a label the scene re-authors is shown
  * exactly once.
  *
  * The request names a group, never a text: the element that is left out is the one the
  * source itself marks as that group's label. A text the source carries anywhere else — in
  * this embed, in another group or in another embed — is never left out, so a wording that
  * two embeds share cannot take both copies with it.
  */
 readonly omitLabelGroups?:readonly string[];
}
export interface AdaptedExplainerSource {readonly svg:string;readonly nodeCount:number;readonly textCharacters:number;readonly revealTargets:Readonly<Record<string,string>>;readonly normalizedSha256:string;readonly containsUse:boolean;readonly useRevealGroups:readonly string[];readonly unitCounts:Readonly<Record<string,number>>;readonly revealAncestors:Readonly<Record<string,readonly string[]>>;readonly labels:readonly AdaptedExplainerLabel[]}

export function adaptExplainerSource(input:ExplainerSvgGroup,namespace:string,options?:AdaptedExplainerSourceOptions):AdaptedExplainerSource{
 ensure(/^[a-zA-Z][a-zA-Z0-9_-]{0,100}$/.test(namespace));
 ensure(Buffer.byteLength(input.svg,'utf8')<=256*1024&&digest(input.svg)===input.output_sha256);
 ensure(input.reveal_group_ids.length<=128&&new Set(input.reveal_group_ids).size===input.reveal_group_ids.length);
 const stack:Node[]=[],ids=new Map<string,string>(),all:Node[]=[];let root:Node|undefined,textCharacters=0;
 const parser=new SaxesParser({xmlns:true,position:false});
 parser.on('doctype',fail);parser.on('processinginstruction',fail);parser.on('error',fail);
 parser.on('opentag',tag=>{
  ensure(tag.uri===NS&&tag.prefix===''&&elements.has(tag.local)&&stack.length<48&&all.length<4096);
  const node:Node={name:tag.local,attributes:new Map(),children:[]};all.push(node);
  for(const attr of Object.values(tag.attributes)){
   if(attr.name==='xmlns'){ensure(attr.value===NS);continue;}
   if(attr.prefix==='xmlns'){ensure(attr.local==='xlink'&&attr.value===XLINK);continue;}
   ensure(!attr.prefix||(attr.prefix==='xlink'&&attr.local==='href'&&attr.uri===XLINK));
   const name=attr.local,value=attr.value;
   ensure(!['data-layer','data-reveal-group','data-explainer-owner','data-svg-source'].includes(name));
   ensure(value.length<=128*1024&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value));
   ensure(geometry.has(name)||properties.has(name)||['id','class','style','href','version','role','focusable','lang'].includes(name)||/^(?:data|aria)-[a-z0-9_-]+$/.test(name));
   ensure(!node.attributes.has(name));node.attributes.set(name,value);
   if(name==='id'){ensure(ident.test(value)&&!ids.has(value));ids.set(value,`${namespace}.n${ids.size}`);}
  }
  if(stack.length){node.parent=stack.at(-1)!;stack.at(-1)!.children.push(node);}else{ensure(!root&&node.name==='svg');root=node;}
  stack.push(node);
 });
 const text=(s:string):void=>{textCharacters+=s.length;ensure(textCharacters<=48000);if(stack.length){ensure(['text','tspan','title','desc','style'].includes(stack.at(-1)!.name)||s.trim()==='');stack.at(-1)!.children.push(s);}else ensure(s.trim()==='');};
 parser.on('text',text);parser.on('cdata',text);parser.on('closetag',()=>{stack.pop();});
 try{parser.write(input.svg).close();}catch{fail();}
 ensure(root&&stack.length===0&&all.some(n=>['path','rect','line','polyline','polygon','circle','ellipse','text','use'].includes(n.name)));
 const source=root!;ensure(source.attributes.get('viewBox')===input.view_box);
 const vb=input.view_box.trim().split(/[ ,]+/).map(Number);ensure(vb.length===4&&vb.every(Number.isFinite)&&vb.every(v=>Math.abs(v)<=1e7)&&vb[2]!>0&&vb[3]!>0);
 const resolve=(id:string):string=>{return ids.get(id)??fail();};
 const reference=(s:string):string=>{ensure(s.startsWith('#')&&ident.test(s.slice(1)));return '#'+resolve(s.slice(1));};
 const numeric=(s:string):void=>{const values=s.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)(?:[eE][-+]?\d+)?/g)??[];ensure(values.length<=16384&&values.every(x=>Number.isFinite(Number(x))&&Math.abs(Number(x))<=1e7));};
 function value(node:CssNode):void{
  css.walk(node,n=>{
   ensure(n.type!=='Raw'&&n.type!=='Atrule'&&n.type!=='Declaration');
   if(n.type==='Function')ensure(staticFunctions.has(unescapeCss(n.name??'').toLowerCase()));
   if(n.type==='Url'){ensure(typeof n.value==='string');n.value=reference(unescapeCss(n.value as string));}
   if(n.type==='String'||n.type==='Identifier')ensure(!/[<>\u0000-\u001f]/.test(unescapeCss(String(n.value??n.name??''))));
   if(['Number','Dimension','Percentage'].includes(n.type)){ensure(typeof n.value==='string');numeric(n.value as string);}
  });
 }
 function declarations(raw:string):string{
  const ast=css.parse(raw,{context:'declarationList',parseCustomProperty:true});
  for(const d of ast.children?.toArray()??[]){
   ensure(d.type==='Declaration'&&!d.important&&typeof d.property==='string'&&typeof d.value==='object');
   const property=unescapeCss(d.property!).toLowerCase();ensure(properties.has(property)||/^--[a-zA-Z][a-zA-Z0-9_-]{0,80}$/.test(property));value(d.value as CssNode);
  }
  const result=css.generate(ast);ensure(!result.includes('<'));return result;
 }
 function stylesheet(raw:string):string{
  const ast=css.parse(raw,{context:'stylesheet',parseCustomProperty:true});let out='';
  for(const rule of ast.children?.toArray()??[]){
   ensure(rule.type==='Rule'&&rule.prelude?.type==='SelectorList'&&rule.block);
   const selectors=rule.prelude!.children!.toArray().map(selector=>{
    css.walk(selector,n=>{
     ensure(!['Raw','Atrule','PseudoElementSelector','AttributeSelector'].includes(n.type));
     if(n.type==='PseudoClassSelector'){
      const name=unescapeCss(n.name??'').toLowerCase();ensure(['root','where','is','not'].includes(name));
      if(name==='root'){n.type='ClassSelector';n.name=namespace+'-root';delete n.children;}
     }
     if(n.type==='IdSelector')n.name=cssId(resolve(unescapeCss(n.name??'')));
     if(n.type==='ClassSelector'||n.type==='TypeSelector')ensure(n.name==='*'||/^[a-zA-Z0-9_-]+$/.test(unescapeCss(n.name??'')));
    });
    return '#'+cssId(namespace+'.scope')+' '+css.generate(selector);
   });
   out+=selectors.join(',')+'{'+declarations(css.generate(rule.block!).slice(1,-1))+'}';
  }
  return out;
 }
 try{
  for(const node of all){
   for(const [key,raw]of node.attributes){
    if(key==='id')node.attributes.set(key,resolve(raw));
    else if(key==='href')node.attributes.set(key,reference(raw));
    else if(key==='style')node.attributes.set(key,declarations(raw));
    else if(key==='class'){ensure(raw.split(/\s+/).every(v=>!v||/^[a-zA-Z0-9_-]+$/.test(v)));}
    else if(key==='aria-labelledby'||key==='aria-describedby')node.attributes.set(key,raw.trim().split(/\s+/).map(resolve).join(' '));
    else if(properties.has(key)){
     const ast=css.parse(raw,{context:'value',parseCustomProperty:true});value(ast);node.attributes.set(key,css.generate(ast));
    }else if(geometry.has(key)){
     numeric(raw);
     if(key==='d')ensure(/^[MmLlHhVvCcSsQqTtAaZz0-9eE+.,\s-]*$/.test(raw));
     if(key==='transform'||key==='gradientTransform'||key==='patternTransform')ensure(/^(?:(?:matrix|translate|scale|rotate|skewX|skewY)\s*\(\s*[-+0-9.eE,\s]+\)\s*)+$/.test(raw)&&raw.split('(').length<=33);
    }
   }
   if(node.name==='style')node.children=[stylesheet(node.children.join(''))];
  }
 }catch{fail();}
 source.attributes.set('class',((source.attributes.get('class')??'')+' '+namespace+'-root').trim());
 const targets:Record<string,string>=Object.create(null) as Record<string,string>;
 for(const id of input.reveal_group_ids){const node=all.find(n=>n.attributes.get('id')===resolve(id));ensure(node?.name==='g');node!.attributes.set('data-reveal-group',id);targets[id]=resolve(id);}
 // Remove author-supplied execution hooks even when a source tries to imitate our markers.
 for(const n of all){ensure(!n.attributes.has('data-layer')&&!n.attributes.has('data-explainer-owner'));if(n.attributes.has('data-reveal-group'))ensure(input.reveal_group_ids.some(id=>targets[id]===n.attributes.get('id')&&n.attributes.get('data-reveal-group')===id));}
 // The source's own label semantics: a group that declares `data-node-label` names the label
 // it shows, and the text element that carries that same text is that label. The marker belongs
 // to the source, so a label is located without rewriting arbitrary SVG.
 const textContent=(node:Node):string=>{let out='';for(const child of node.children)out+=typeof child==='string'?child:textContent(child);return out;};
 const descendantTexts=(node:Node):Node[]=>{const found:Node[]=[];const walk=(current:Node):void=>{for(const child of current.children){if(typeof child==='string')continue;if(child.name==='text')found.push(child);walk(child);}};walk(node);return found;};
 // The source is a nested `<svg>`: its own frame and viewBox decide where its content lands in
 // the scene canvas. Without `preserveAspectRatio` the default `xMidYMid meet` applies — one
 // uniform scale, the smaller of the two, centred in the frame — and every length of the source
 // is scaled by it.
 const aspect=source.attributes.get('preserveAspectRatio')?.trim();
 const frameX=Number(source.attributes.get('x')??'0'),frameY=Number(source.attributes.get('y')??'0');
 const frameWidth=Number(source.attributes.get('width')),frameHeight=Number(source.attributes.get('height'));
 const placeable=(aspect===undefined||aspect===''||aspect==='xMidYMid meet')&&Number.isFinite(frameWidth)&&Number.isFinite(frameHeight)&&frameWidth>0&&frameHeight>0;
 const scale=placeable?Math.min(frameWidth/vb[2]!,frameHeight/vb[3]!):0;
 const originX=frameX+(frameWidth-vb[2]!*scale)/2,originY=frameY+(frameHeight-vb[3]!*scale)/2;
 const legalFill=/^#[a-fA-F0-9]{6}$/;
 const labels:AdaptedExplainerLabel[]=[];
 // The element each group's own label lives in. The request to leave a label out names the
 // group, so the element that is left out is this one and not a text with the same wording.
 const labelNodes=new Map<string,Node>();
 for(const id of input.reveal_group_ids){
  const group=all.find(n=>n.attributes.get('id')===targets[id]);
  if(!group||!placeable)continue;
  const texts=descendantTexts(group);
  const declared=(group.attributes.get('data-node-label')??'').trim();
  const marked=texts.filter(t=>t.attributes.has('data-node-label'));
  const matched=declared.length>0?texts.filter(t=>textContent(t).trim()===declared):marked;
  // A label that is not named once is not locatable, so it is not offered at all.
  if(matched.length!==1)continue;
  const chosen=matched[0]!;
  const x=Number(chosen.attributes.get('x')),y=Number(chosen.attributes.get('y')),fontSize=Number(chosen.attributes.get('font-size'));
  const fill=chosen.attributes.get('fill')??'',anchor=chosen.attributes.get('text-anchor')??'start';
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(fontSize)||fontSize<=0)continue;
  if(!legalFill.test(fill))continue;
  if(anchor!=='start'&&anchor!=='middle'&&anchor!=='end')continue;
  const text=textContent(chosen).trim();
  if(text.length===0||/[\u0000-\u001f\ud800-\udfff]/u.test(text))continue;
  labelNodes.set(id,chosen);
  labels.push({group_id:id,text,primitive:{kind:'text',x:Math.round((originX+(x-vb[0]!)*scale)*100),y:Math.round((originY+(y-vb[1]!)*scale)*100),font_size:Math.round(fontSize*scale*100),text,fill:fill.toLowerCase(),anchor}});
 }
 // A label the scene authors itself is not shown twice: the source's own copy of that one
 // element is left out of this rendering and the scene draws the label once. The request
 // names the source's own group, so the element that is left out is the one the source marks
 // as that group's label — never a text that merely carries the same wording, and never a
 // text of another embed. The stored source bytes are never touched.
 const omitted=new Set<Node>();
 for(const groupId of options?.omitLabelGroups??[]){
  const group=all.find(n=>n.attributes.get('id')===targets[groupId]);
  ensure(group!==undefined&&group.name==='g');
  const node=labelNodes.get(groupId);
  ensure(node!==undefined);
  omitted.add(node!);
 }
 function serialize(node:Node):string{
  if(omitted.has(node))return '';
  const attrs=[...node.attributes].sort(([a],[b])=>a.localeCompare(b,'en')).map(([k,v])=>' '+k+'="'+escape(v)+'"').join('');
  return '<'+node.name+attrs+'>'+node.children.map(c=>typeof c==='string'?(node.name==='style'?c:escape(c)):serialize(c)).join('')+'</'+node.name+'>';
 }
 const svg='<g id="'+namespace+'.scope" data-svg-source="'+escape(input.source_ref)+'">'+serialize(source)+'</g>';
 ensure(Buffer.byteLength(svg,'utf8')<=512*1024);
 const containsUse=(n:Node):boolean=>n.name==='use'||n.children.some(c=>typeof c!=='string'&&containsUse(c));
 const useRevealGroups=input.reveal_group_ids.filter(id=>containsUse(all.find(n=>n.attributes.get('id')===targets[id])!));
 const countUnits=(n:Node):number=>['defs','mask','clipPath','pattern','marker'].includes(n.name)?0:(['rect','circle','ellipse'].includes(n.name)?1:0)+n.children.reduce<number>((sum,c)=>sum+(typeof c==='string'?0:countUnits(c)),0);
 const inDefinition=(n:Node):boolean=>['defs','mask','clipPath','pattern','marker'].includes(n.name)||(n.parent!==undefined&&inDefinition(n.parent));
 const unitCounts=Object.fromEntries(input.reveal_group_ids.map(id=>{const n=all.find(n=>n.attributes.get('id')===targets[id])!;return [id,inDefinition(n)?0:countUnits(n)];}));
 const revealAncestors=Object.fromEntries(input.reveal_group_ids.map(id=>{const parents:string[]=[];let n=all.find(n=>n.attributes.get('id')===targets[id])!.parent;while(n){const group=n.attributes.get('data-reveal-group');if(group)parents.push(group);n=n.parent;}return [id,parents];}));
 return {svg,nodeCount:all.length,textCharacters,revealTargets:targets,normalizedSha256:digest(svg),containsUse:containsUse(source),useRevealGroups,unitCounts,revealAncestors,labels};
}
