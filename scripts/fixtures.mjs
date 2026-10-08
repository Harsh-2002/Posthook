import { execFileSync } from 'node:child_process'
import { mkdir,writeFile } from 'node:fs/promises'
await mkdir('artifacts/media',{recursive:true})
function ffmpeg(args){execFileSync('ffmpeg',['-loglevel','error',...args,'-y'],{stdio:'pipe'})}
for(const ext of ['png','jpg','webp','gif','avif'])ffmpeg(['-f','lavfi','-i','color=c=blue:s=640x360','-frames:v','1',`artifacts/media/image.${ext}`])
for(const ext of ['wav','mp3','ogg','m4a'])ffmpeg(['-f','lavfi','-i','sine=frequency=440:duration=1',`artifacts/media/audio.${ext}`])
ffmpeg(['-f','lavfi','-i','color=c=blue:s=320x180:d=1','-c:v','libx264','-pix_fmt','yuv420p','-movflags','+faststart','artifacts/media/video.mp4'])
ffmpeg(['-f','lavfi','-i','color=c=blue:s=320x180:d=1','-c:v','libvpx-vp9','artifacts/media/video.webm'])
await writeFile('artifacts/media/output.log','Posthook fixture log\n')
console.log('Created synthetic image/audio/video fixtures (requires ffmpeg).')
