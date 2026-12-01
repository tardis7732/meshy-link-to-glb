import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import backend from './server/index.js';
const root=resolve(import.meta.dirname||new URL('.',import.meta.url).pathname.replace(/^\/(.:)/,'$1'));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8'};
http.createServer(async(req,res)=>{try{const url=new URL(req.url,'http://127.0.0.1:8765');if(['/resolve','/asset','/health'].includes(url.pathname)){const r=await backend.fetch(new Request(url,{headers:req.headers}));res.writeHead(r.status,Object.fromEntries(r.headers));if(r.body)for await(const chunk of r.body)res.write(chunk);res.end();return;}const path=resolve(root,'.'+decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname));if(!path.startsWith(root+'\\')&&!path.startsWith(root+'/'))throw new Error('Path');const content=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream','Cache-Control':'no-store'});res.end(content);}catch{res.writeHead(404);res.end('Not found');}}).listen(8765,'127.0.0.1',()=>console.log('Local: http://127.0.0.1:8765'));
