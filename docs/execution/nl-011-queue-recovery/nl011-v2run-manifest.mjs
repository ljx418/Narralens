import {createHash} from 'node:crypto';
import {readdirSync,statSync,readFileSync,lstatSync} from 'node:fs';
import {join,relative} from 'node:path';
const roots=process.argv.slice(2);
const lines=[];
for(const root of roots){
 let st; try{st=lstatSync(root);}catch{continue;}
 if(!st.isDirectory())continue;
 const walk=(dir)=>{for(const name of readdirSync(dir).sort()){
  const p=join(dir,name); const s=lstatSync(p);
  if(s.isDirectory()){walk(p);continue;}
  if(s.isSymbolicLink()){lines.push(`${relative(root,p)}\tSYMLINK\t${s.size}\t${s.mtimeMs}`);continue;}
  const sha=createHash('sha256').update(readFileSync(p)).digest('hex');
  lines.push(`${relative(root,p)}\t${s.size}\t${s.mtimeMs}\t${sha}`);
 }};
 walk(root);
}
process.stdout.write(lines.join('\n')+'\n');
