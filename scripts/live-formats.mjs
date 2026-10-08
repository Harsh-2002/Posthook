import { readFile,writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const checks=[]
for(const [stem,extensions,kind]of [['image',['png','jpg','webp','gif','avif'],'image'],['audio',['wav','mp3','ogg','m4a'],'audio'],['video',['mp4','webm'],'video']]){
 for(const ext of extensions){const name=stem+'.'+ext,bytes=await readFile('artifacts/media/'+name);const response=await fetch('https://posthook.dev/api/upload?filename='+name,{method:'POST',body:bytes});assert.equal(response.status,201);const share=await response.json();try{assert.equal(share.previewKind,kind);const raw=await fetch(share.rawUrl,{redirect:'manual'});assert.equal(raw.status,302);const file=await fetch(raw.headers.get('location'));assert.equal(file.status,200);assert.deepEqual(Buffer.from(await file.arrayBuffer()),bytes);checks.push(name);console.log('PASS valid media',name)}finally{await fetch('https://posthook.dev/api/shares/'+share.token,{method:'DELETE',headers:{Authorization:'Bearer '+share.deleteCapability}})}}
}
await writeFile('artifacts/live-formats.json',JSON.stringify({at:new Date().toISOString(),checks},null,2))
