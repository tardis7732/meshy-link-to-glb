const PAGE_HOSTS = new Set(['www.meshy.ai', 'meshy.ai']);
const ASSET_HOSTS = new Set(['api.meshy.ai', 'assets.meshy.ai', 'cdn.meshy.ai']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_END = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i;
const API = 'https://www.meshy.ai/meshyd-api/web';
const MAX_BYTES = 256 * 1024 * 1024;
const ORIGIN = 'https://tardis7732.github.io';

export class ResolverError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}
export function parsePageUrl(input) {
  let url;
  try { url = new URL(input); } catch { throw new ResolverError('올바른 Meshy 공유 링크를 입력해 주세요.'); }
  if (url.protocol !== 'https:' || !PAGE_HOSTS.has(url.hostname) || url.username || url.password || url.port)
    throw new ResolverError('https://www.meshy.ai/ 주소만 사용할 수 있습니다.');
  url.search = ''; url.hash = '';
  const p = url.pathname;
  if (/^\/s\/[a-z0-9_-]{3,64}\/?$/i.test(p)) return {kind: 'short', url};
  const id = p.match(UUID_END)?.[1]?.toLowerCase();
  if (id && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?posts\//i.test(p)) return {kind: 'post', id, url};
  if (id && /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?3d-models\//i.test(p)) return {kind: 'task', id, url};
  throw new ResolverError('Meshy의 /s/ 공유 링크나 공개 모델 페이지 주소를 넣어 주세요.');
}
export function validateAsset(input) {
  let url;
  try { url = new URL(input); } catch { throw new ResolverError('모델 파일 주소가 올바르지 않습니다.', 502); }
  if (url.protocol !== 'https:' || !ASSET_HOSTS.has(url.hostname) || url.username || url.password || url.port ||
      !/\/tasks\/[0-9a-f-]{36}\/output\/[^/]+\.(meshy|glb)$/i.test(url.pathname))
    throw new ResolverError('지원하지 않는 모델 파일 주소입니다.', 502);
  return url;
}
async function boundedJson(response) {
  if (!response.ok) throw new ResolverError(response.status === 404 ? '공개 모델을 찾을 수 없습니다.' : 'Meshy가 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.', 502);
  if (Number(response.headers.get('content-length')) > 2 * 1024 * 1024) throw new ResolverError('모델 정보가 너무 큽니다.', 502);
  const reader = response.body.getReader(); const chunks = []; let total = 0;
  try {
    while (true) { const {done, value} = await reader.read(); if (done) break; total += value.length;
      if (total > 2 * 1024 * 1024) { await reader.cancel(); throw new ResolverError('모델 정보가 너무 큽니다.', 502); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(total); let offset=0; for (const chunk of chunks) {bytes.set(chunk,offset); offset+=chunk.length;}
  let data; try { data=JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ResolverError('Meshy에서 모델 정보를 받지 못했습니다.', 502); }
  if (data.code !== 'OK' || !data.result) throw new ResolverError('공개된 모델만 사용할 수 있습니다.', 404);
  return data.result;
}
function get(url, fetchImpl) {
  return fetchImpl(url.toString(), {method:'GET', redirect:'manual', credentials:'omit', headers:{Accept:'application/json'}, signal:AbortSignal.timeout(25000)});
}
export async function resolveModel(input, fetchImpl = fetch) {
  let page = parsePageUrl(input);
  for (let i=0; page.kind === 'short'; i++) {
    if (i >= 4) throw new ResolverError('공유 링크의 연결이 너무 많습니다.', 502);
    const response = await get(page.url, fetchImpl);
    const location = response.headers.get('location');
    await response.body?.cancel();
    if (![301,302,303,307,308].includes(response.status) || !location) throw new ResolverError('공유 링크를 확인할 수 없습니다. 모델 페이지의 전체 주소를 넣어 주세요.',502);
    page = parsePageUrl(new URL(location,page.url).href);
  }
  let name = 'meshy-model'; let taskId = page.id;
  if (page.kind === 'post') {
    const post = await boundedJson(await get(`${API}/public/community/posts/${page.id}`,fetchImpl));
    if (post.state && post.state !== 'published') throw new ResolverError('공개된 게시글만 사용할 수 있습니다.',404);
    const item = post.coverItem?.kind === 'model' ? post.coverItem : post.items?.find(item => item.kind === 'model');
    taskId = item?.refId;
    if (typeof taskId !== 'string' || !UUID.test(taskId)) throw new ResolverError('게시글에 변환할 3D 모델이 없습니다.',404);
    name = post.title || item.objectPrompt || name;
  }
  const task = await fetchTask(taskId,fetchImpl);
  if (name === 'meshy-model') name = task.name || name;
  return {name:String(name).slice(0,120), taskId, sourceUrl:page.url.href, assetUrl:task.assetUrl, license:task.license};
}
export async function fetchTask(id, fetchImpl = fetch) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new ResolverError('모델 ID가 올바르지 않습니다.');
  const task = await boundedJson(await get(`${API}/public/v2/tasks/${id}`,fetchImpl));
  for (const key of ['texture','generate','remesh','draft','stylize']) {
    const section = task.result?.[key];
    if (section?.modelUrl) return {assetUrl:validateAsset(section.modelUrl).href,name:task.name,license:task.license || task.args?.draft?.license || null};
  }
  throw new ResolverError('아직 다운로드할 모델이 없습니다.',404);
}
function cors(request) {
  const origin=request.headers.get('Origin');
  if (origin && origin !== ORIGIN && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) throw new ResolverError('허용되지 않은 페이지 요청입니다.',403);
  return {'Access-Control-Allow-Origin':origin || ORIGIN,'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Expose-Headers':'Content-Length','Vary':'Origin','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
}
export async function handleRequest(request, fetchImpl = fetch) {
  let headers = {};
  try {
    headers = cors(request);
    if (request.method === 'OPTIONS') return new Response(null,{status:204,headers});
    if (request.method !== 'GET') return Response.json({error:'GET만 지원합니다.'},{status:405,headers});
    const url = new URL(request.url);
    if (url.pathname === '/health' || url.pathname === '/') return Response.json({ok:true,service:'Meshy GLB Link Resolver'},{headers});
    if (url.pathname === '/resolve') {
      const input=url.searchParams.get('url');
      if (!input || input.length > 2048) throw new ResolverError('Meshy 링크를 입력해 주세요.');
      const model=await resolveModel(input,fetchImpl);
      return Response.json({...model,assetPath:`/asset?task=${encodeURIComponent(model.taskId)}`},{headers});
    }
    if (url.pathname === '/asset') {
      const task=await fetchTask(url.searchParams.get('task'),fetchImpl);
      let asset=validateAsset(task.assetUrl), response;
      for (let i=0;i<4;i++) {
        response=await get(asset,fetchImpl);
        if (![301,302,303,307,308].includes(response.status)) break;
        const location=response.headers.get('location'); await response.body?.cancel();
        if (!location) throw new ResolverError('모델 파일을 열 수 없습니다.',502);
        asset=validateAsset(new URL(location,asset).href);
      }
      if (!response?.ok || !response.body) throw new ResolverError('모델 다운로드에 실패했습니다. 다시 시도해 주세요.',502);
      const length=Number(response.headers.get('content-length') || 0);
      if (length > MAX_BYTES) {await response.body.cancel();throw new ResolverError('256MB 이하 모델만 지원합니다.',413);}
      let transferred=0;
      const stream=response.body.pipeThrough(new TransformStream({transform(chunk,controller){transferred+=chunk.length;if(transferred>MAX_BYTES) throw new Error('Model size limit');controller.enqueue(chunk);}}));
      return new Response(stream,{headers:{...headers,'Content-Type':'application/octet-stream',...(length?{'Content-Length':String(length)}:{})}});
    }
    return Response.json({error:'주소를 찾을 수 없습니다.'},{status:404,headers});
  } catch (error) {
    return Response.json({error:error instanceof ResolverError ? error.message : '연결 시간이 초과되었거나 서버에 연결할 수 없습니다. 다시 시도해 주세요.'},{status:error.status || 502,headers});
  }
}
export default {fetch(request){return handleRequest(request);}};
