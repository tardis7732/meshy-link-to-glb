import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePageUrl, validateAsset, resolveModel, fetchTask, handleRequest} from '../server/index.js';

const POST = '01a00c9c-6447-7606-b93e-42e5b27ea5af';
const TASK = '01a00c94-c157-7752-ad9a-a55e6dcf5513';
const PAGE = `https://www.meshy.ai/ko/posts/bomba-${POST}`;
const SHORT = 'https://www.meshy.ai/s/vkBU4r';
const API = 'https://www.meshy.ai/meshyd-api/web';
const ASSET = `https://api.meshy.ai/misc/cdn-models/owner/tasks/${TASK}/output/model.meshy?sign=example`;
const ORIGIN = 'https://tardis7732.github.io';
const json = result => Response.json({code:'OK', result});
const post = (extra={}) => ({state:'published', title:'bomba', coverItem:{kind:'model',refId:TASK}, ...extra});
const task = (extra={}) => ({name:'Urban Pigeon',license:'cc0',result:{texture:{modelUrl:ASSET}},...extra});
function mockFetch(routes) {
  const calls=[];
  const fn=async (url,options) => {
    calls.push({url,options});
    assert.equal(options.method,'GET');
    assert.equal(options.redirect,'manual');
    assert.equal(options.credentials,'omit');
    assert.deepEqual(Object.keys(options.headers),['Accept']);
    const route=routes[url];
    assert.ok(route,`Unexpected outbound URL: ${url}`);
    return typeof route==='function' ? route(calls) : route;
  };
  fn.calls=calls;
  return fn;
}

test('accepts supported links, strips tracking data, and derives IDs',()=>{
  assert.equal(parsePageUrl(SHORT).kind,'short');
  const parsed=parsePageUrl(`${PAGE}?utm_source=test#fragment`);
  assert.equal(parsed.kind,'post'); assert.equal(parsed.id,POST);
  assert.equal(parsed.url.href,PAGE);
  assert.equal(parsePageUrl(`https://meshy.ai/3d-models/bird-${TASK}/`).kind,'task');
});

test('rejects unsafe and unsupported input before any network request',async()=>{
  for(const input of ['http://www.meshy.ai/s/vkBU4r','https://www.meshy.ai.evil.test/s/vkBU4r',
    'https://evil.test/https://www.meshy.ai/s/vkBU4r','https://user:pass@www.meshy.ai/s/vkBU4r',
    'https://www.meshy.ai:444/s/vkBU4r','https://127.0.0.1/s/vkBU4r',
    'https://www.meshy.ai/workspace','javascript:alert(1)','not a URL']) {
    let called=false;
    await assert.rejects(()=>resolveModel(input,()=>{called=true;}));
    assert.equal(called,false,input);
  }
});

test('asset allowlist rejects lookalike hosts, credentials, unexpected routes and protocols',()=>{
  assert.equal(validateAsset(ASSET).href,ASSET);
  for(const input of [ASSET.replace('api.meshy.ai','api.meshy.ai.evil.test'),
    ASSET.replace('https:','http:'),ASSET.replace('api.meshy.ai','user:pass@api.meshy.ai'),
    ASSET.replace('api.meshy.ai','api.meshy.ai:444'),
    'https://api.meshy.ai/admin/secrets','https://localhost/tasks/'+TASK+'/output/model.glb',
    ASSET.replace('model.meshy','model.html')]) assert.throws(()=>validateAsset(input),input);
});

test('resolves shortlink to published post to task without reading page HTML',async()=>{
  const fetch=mockFetch({
    [SHORT]:()=>new Response(null,{status:301,headers:{Location:`${PAGE}?utm_source=test`}}),
    [`${API}/public/community/posts/${POST}`]:()=>json(post()),
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task())
  });
  const result=await resolveModel(SHORT,fetch);
  assert.equal(result.name,'bomba'); assert.equal(result.taskId,TASK);
  assert.equal(result.sourceUrl,PAGE); assert.equal(result.assetUrl,ASSET);
  assert.equal(result.license,'cc0'); assert.equal(fetch.calls.length,3);
});

test('checks every shortlink redirect before following',async()=>{
  for(const location of ['https://evil.test/s/abc','http://www.meshy.ai/s/abc',
    'https://www.meshy.ai:444/s/abc','https://user:pass@www.meshy.ai/s/abc']) {
    const fetch=mockFetch({[SHORT]:()=>new Response(null,{status:302,headers:{Location:location}})});
    await assert.rejects(()=>resolveModel(SHORT,fetch));
    assert.equal(fetch.calls.length,1);
  }
});

test('bounds redirect loops and rejects non-redirect shortlink responses',async()=>{
  const fetch=mockFetch({[SHORT]:()=>new Response(null,{status:302,headers:{Location:SHORT}})});
  await assert.rejects(()=>resolveModel(SHORT,fetch),/연결이 너무 많/);
  assert.equal(fetch.calls.length,4);
  const noRedirect=mockFetch({[SHORT]:()=>new Response('<html>challenge</html>')});
  await assert.rejects(()=>resolveModel(SHORT,noRedirect),/공유 링크/);
});

test('rejects unpublished posts and posts without a valid model reference',async()=>{
  for(const result of [post({state:'draft'}),post({coverItem:{kind:'model',refId:'not-a-uuid'}}),
    post({coverItem:{kind:'image'},items:[{kind:'image'}]})]) {
    const fetch=mockFetch({[`${API}/public/community/posts/${POST}`]:()=>json(result)});
    await assert.rejects(()=>resolveModel(PAGE,fetch));
    assert.equal(fetch.calls.length,1);
  }
});

test('finds a model in items when cover is an image',async()=>{
  const fetch=mockFetch({
    [`${API}/public/community/posts/${POST}`]:()=>json(post({coverItem:{kind:'image'},items:[{kind:'model',refId:TASK}]})),
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task())
  });
  assert.equal((await resolveModel(PAGE,fetch)).taskId,TASK);
});

test('prefers textured result and supports generated-model fallback',async()=>{
  const generated=ASSET.replace('model.meshy','generated.glb');
  const fetch=mockFetch({[`${API}/public/v2/tasks/${TASK}`]:()=>json(task({result:{generate:{modelUrl:generated},texture:{modelUrl:ASSET}}}))});
  assert.equal((await fetchTask(TASK,fetch)).assetUrl,ASSET);
  const fallback=mockFetch({[`${API}/public/v2/tasks/${TASK}`]:()=>json(task({result:{generate:{modelUrl:generated}}}))});
  assert.equal((await fetchTask(TASK,fallback)).assetUrl,generated);
});

test('rejects malformed, oversized, unavailable or private metadata',async()=>{
  const factory=[
    ()=>new Response('not json'),
    ()=>Response.json({code:'FORBIDDEN',result:{}}),
    ()=>new Response(null,{status:404}),
    ()=>new Response('{}',{headers:{'Content-Length':String(2*1024*1024+1)}}),
    ()=>new Response(' '.repeat(2*1024*1024+1)),
    ()=>json(task({result:{}})),
    ()=>json(task({result:{texture:{modelUrl:ASSET.replace('api.meshy.ai','evil.test')}}}))
  ];
  for(const response of factory) {
    const fetch=mockFetch({[`${API}/public/v2/tasks/${TASK}`]:response});
    await assert.rejects(()=>fetchTask(TASK,fetch));
  }
});

test('HTTP resolver returns bounded public metadata and exact-origin CORS',async()=>{
  const fetch=mockFetch({
    [`${API}/public/community/posts/${POST}`]:()=>json(post()),
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task())
  });
  const response=await handleRequest(new Request(`https://resolver.test/resolve?url=${encodeURIComponent(PAGE)}`,{headers:{Origin:ORIGIN,Cookie:'private=do-not-forward',Authorization:'Bearer do-not-forward'}}),fetch);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),ORIGIN);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal((await response.json()).assetPath,`/asset?task=${TASK}`);
});

test('HTTP routes reject disallowed origins, methods and missing/oversized URL',async()=>{
  const never=()=>assert.fail('Should not fetch');
  const cases=[
    [new Request('https://resolver.test/health',{headers:{Origin:'https://evil.test'}}),403],
    [new Request('https://resolver.test/resolve',{method:'POST'}),405],
    [new Request('https://resolver.test/resolve'),400],
    [new Request('https://resolver.test/resolve?url='+'x'.repeat(2049)),400],
    [new Request('https://resolver.test/asset?task=bad'),400],
    [new Request('https://resolver.test/unknown'),404]
  ];
  for(const [request,status] of cases) assert.equal((await handleRequest(request,never)).status,status);
  const preflight=await handleRequest(new Request('https://resolver.test/resolve',{method:'OPTIONS',headers:{Origin:ORIGIN}}),never);
  assert.equal(preflight.status,204);
});

test('asset download resolves a fresh signed URL and streams bytes without request secrets',async()=>{
  const bytes=new Uint8Array([77,69,83,72,89]);
  const fetch=mockFetch({
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task()),
    [ASSET]:()=>new Response(bytes,{headers:{'Content-Length':String(bytes.length)}})
  });
  const response=await handleRequest(new Request(`https://resolver.test/asset?task=${TASK}`,{headers:{Origin:ORIGIN,Cookie:'secret=1'}}),fetch);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Content-Type'),'application/octet-stream');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes);
});

test('asset redirect cannot reach a third-party host or unsupported path',async()=>{
  for(const location of ['https://evil.test/file','https://api.meshy.ai/admin/secrets']) {
    const fetch=mockFetch({
      [`${API}/public/v2/tasks/${TASK}`]:()=>json(task()),
      [ASSET]:()=>new Response(null,{status:302,headers:{Location:location}})
    });
    const response=await handleRequest(new Request(`https://resolver.test/asset?task=${TASK}`),fetch);
    assert.equal(response.status,502); assert.equal(fetch.calls.length,2);
  }
});

test('asset redirect loops and oversized declared payload fail safely',async()=>{
  const looping=mockFetch({
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task()),
    [ASSET]:()=>new Response(null,{status:302,headers:{Location:ASSET}})
  });
  assert.equal((await handleRequest(new Request(`https://resolver.test/asset?task=${TASK}`),looping)).status,502);
  assert.equal(looping.calls.length,5);
  const oversized=mockFetch({
    [`${API}/public/v2/tasks/${TASK}`]:()=>json(task()),
    [ASSET]:()=>new Response(new Uint8Array([0]),{headers:{'Content-Length':String(256*1024*1024+1)}})
  });
  assert.equal((await handleRequest(new Request(`https://resolver.test/asset?task=${TASK}`),oversized)).status,413);
});

test('unexpected upstream errors are sanitized rather than exposed to users',async()=>{
  const response=await handleRequest(new Request(`https://resolver.test/resolve?url=${encodeURIComponent(PAGE)}`),()=>{throw new Error('SECRET_INTERNAL_VALUE');});
  assert.equal(response.status,502);
  assert.doesNotMatch(await response.text(),/SECRET_INTERNAL_VALUE/);
});
