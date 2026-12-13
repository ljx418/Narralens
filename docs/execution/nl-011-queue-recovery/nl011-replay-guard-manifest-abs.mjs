import {createHash} from 'node:crypto';
import {readdirSync,lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
// Only regular files and symlinks are recorded; sockets/fifos are skipped (the
// preparation round's baseline did the same, so the diff stays comparable).
const roots=process.argv.slice(2);
const lines=[];
for(const root of roots){
 let st; try{st=lstatSync(root);}catch{continue;}
 if(!st.isDirectory())continue;
 const walk=(dir)=>{for(const name of readdirSync(dir).sort()){
  const p=join(dir,name); const s=lstatSync(p);
  if(s.isDirectory()){walk(p);continue;}
  if(s.isSymbolicLink()){lines.push(`${p}\tSYMLINK\t${s.size}\t${s.mtimeMs}`);continue;}
  if(!s.isFile())continue;
  const sha=createHash('sha256').update(readFileSync(p)).digest('hex');
  lines.push(`${p}\t${s.size}\t${s.mtimeMs}\t${sha}`);
 }};
 walk(root);
}
process.stdout.write(lines.join('\n')+'\n');
