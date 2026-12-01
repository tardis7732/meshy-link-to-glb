import {meshyToGlb} from './lib/decrypt.js';
import {decompressGlb} from './lib/decompress.js';
import {parseGlb} from './lib/glb.js';
import {MeshoptDecoder} from './lib/meshopt_decoder.module.js';
self.onmessage = async ({data}) => {
  try {
    const decrypted=await meshyToGlb(data.buffer);
    const output=await decompressGlb(decrypted,MeshoptDecoder);
    const {json}=parseGlb(output);
    if ([...(json.buffers??[]),...(json.images??[])].some(v=>v.uri&&!v.uri.startsWith('data:'))) throw new Error('별도 텍스처나 데이터 파일이 필요한 모델입니다. 원본 앱에서 GLB로 내보내 주세요.');
    let vertices=0,triangles=0;
    for(const mesh of json.meshes??[]) for(const p of mesh.primitives??[]) {
      const count=json.accessors[p.attributes.POSITION]?.count||0;
      vertices+=count;
      if(p.mode===undefined||p.mode===4) triangles+=(p.indices===undefined?count:json.accessors[p.indices].count)/3;
    }
    self.postMessage({ok:true,buffer:output,vertices,triangles,images:json.images?.length||0},[output]);
  } catch(error) {self.postMessage({ok:false,error:error.message});}
};
