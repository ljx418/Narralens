import {readFileSync} from 'node:fs';
const PREP='/tmp/nl011-v2run.iwXHIy';
const origin='http://127.0.0.1:39418';
const conn=JSON.parse(readFileSync(`${PREP}/runtime-v2/connection.json`,'utf8'));
const sess=JSON.parse(readFileSync(`${PREP}/evidence/.v2-session`,'utf8'));
const variants={
 'bearer+origin':{Origin:origin,Authorization:'Bearer '+conn.token},
 'bearer+origin+cookie+csrf':{Origin:origin,Authorization:'Bearer '+conn.token,Cookie:sess.cookie,'X-Narralens-CSRF':sess.csrf},
 'cookie+csrf':{Origin:origin,Cookie:sess.cookie,'X-Narralens-CSRF':sess.csrf},
};
for(const [name,headers] of Object.entries(variants)){
 const r=await fetch(origin+'/api/agent/v1/instance',{headers});
 const t=await r.text();
 console.log(name,'->',r.status,t.slice(0,320));
}
