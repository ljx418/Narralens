import {lstatSync,realpathSync,statSync} from 'node:fs';
import {dirname,isAbsolute,relative,resolve,sep} from 'node:path';
import {ProductError} from '../creative/trusted-context.js';
const unavailable=()=>new ProductError('CAPABILITY_UNAVAILABLE','The configured local delivery directory is unavailable or overlaps protected data');
function prospective(path:string):string{
 let parent=resolve(path);
 for(;;){try{const info=lstatSync(parent);if(info.isSymbolicLink()||!info.isDirectory())throw unavailable();break;}
  catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;const next=dirname(parent);if(next===parent)throw unavailable();parent=next;}}
 return resolve(realpathSync(parent),relative(parent,resolve(path)));
}
// DrvFS preserves the spelling of case aliases. Compare its future names
// conservatively and existing ancestors by actual directory identity as well.
const name=(path:string)=>/^\/mnt\/[a-z](?:\/|$)/i.test(path)?path.toLowerCase():path;
const below=(a:string,b:string)=>{const part=relative(name(a),name(b));return part===''||(!isAbsolute(part)&&part!=='..'&&!part.startsWith('..'+sep));};
function identity(path:string):string|undefined{
 try{const info=statSync(path,{bigint:true});return info.isDirectory()?`${info.dev}:${info.ino}`:undefined;}
 catch(error){if(['ENOENT','ENOTDIR'].includes(String((error as NodeJS.ErrnoException).code)))return;throw error;}
}
function ancestorsContain(path:string,id:string|undefined):boolean{
 if(id===undefined)return false;
 for(let current=path;;current=dirname(current)){if(identity(current)===id)return true;if(current===dirname(current))return false;}
}
const overlaps=(a:string,b:string)=>below(a,b)||below(b,a)||ancestorsContain(a,identity(b))||ancestorsContain(b,identity(a));
/** Operator-only media placement. No route or driver may choose this path. The
 * original package store, package IDs, integrity checks and publication stay intact. */
export function personalDeliveryRoot(configured:string|undefined,fallback:string,protectedRoots:readonly string[]):string{
 if(configured===undefined)return resolve(fallback);
 if(!isAbsolute(configured)||configured.includes('\0')||resolve(configured)!==configured)throw unavailable();
 const root=prospective(configured);
 if(root===dirname(root)||/^\/mnt\/[a-z]$/i.test(root)||root!==configured||protectedRoots.some(path=>overlaps(root,prospective(path))))throw unavailable();
 return root;
}
