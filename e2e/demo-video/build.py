# Composes the stage (background, phone, captions) and mixes the voices into polo-demo-voice.mp4.
#   cd <workDir> && python3 -I <repo>/e2e/demo-video/build.py
import json,os,subprocess
HERE=os.path.dirname(os.path.abspath(__file__))
d=json.load(open('timeline.json'));fr=d['frames'];t0=d['t0'];T=d['tEnd']-t0
first=fr[0]['t']-t0
with open('concat.txt','w') as f:
    for i,x in enumerate(fr):
        nxt=fr[i+1]['t'] if i+1<len(fr) else d['tEnd']
        f.write(f"file '{x['file']}'\nduration {max(nxt-x['t'],0.0005):.5f}\n")
    f.write(f"file '{fr[-1]['file']}'\n")
sc=d['scenes']
ins=['-f','concat','-safe','0','-i','concat.txt',
     '-loop','1','-framerate','60','-t',f'{T:.2f}','-i','layers/bg.png',
     '-loop','1','-framerate','60','-t',f'{T:.2f}','-i','layers/mask.png',
     '-loop','1','-framerate','60','-t',f'{T:.2f}','-i','layers/bezel.png']
for i,s in enumerate(sc):
    end=sc[i+1]['start'] if i+1<len(sc) else T
    ins+=['-loop','1','-framerate','60','-t',f'{end-s["start"]+0.05:.2f}','-i',f'layers/scene{i}.png']
na=len(ins)//2  # not used
vi=4+len(sc)
flt=[f"[0:v]setpts=PTS+{first:.3f}/TB,fps=60,scale=468:1013:flags=lanczos,format=rgba[ph]",
     "[2:v]format=gray[m]","[ph][m]alphamerge[phm]",
     "[1:v]format=rgba[bg]","[bg][phm]overlay=1222:33:eof_action=repeat[s0]","[s0][3:v]overlay=0:0[v0]"]
prev='v0'
for i,s in enumerate(sc):
    end=sc[i+1]['start'] if i+1<len(sc) else T
    fd=0.6 if s['caption']=='END' else 0.35
    flt.append(f"[{4+i}:v]format=rgba,fade=t=in:st=0:d={fd}:alpha=1,setpts=PTS+{s['start']:.3f}/TB[c{i}]")
    flt.append(f"[{prev}][c{i}]overlay=0:0:eof_action=pass:enable='between(t,{s['start']:.3f},{end:.3f})'[v{i+1}]")
    prev=f'v{i+1}'
aud=[]
for j,a in enumerate(d['audio']):
    ins+=['-i',f"{HERE}/audio/{a['key']}.mp3"]
    ms=int(max(0,a['t'])*1000)
    gain = 1.0 if a['key'].startswith('n') else 0.95
    flt.append(f"[{vi+j}:a]adelay={ms}|{ms},volume={gain}[a{j}]")
    aud.append(f'[a{j}]')
flt.append(''.join(aud)+f"amix=inputs={len(aud)}:normalize=0,apad[aout]")
cmd=['ffmpeg','-y','-v','error',*ins,'-filter_complex',';'.join(flt),'-map',f'[{prev}]','-map','[aout]','-t',f'{T:.2f}',
     '-c:v','libx264','-crf','18','-preset','medium','-pix_fmt','yuv420p','-r','60','-c:a','aac','-b:a','192k','-movflags','+faststart','polo-demo-voice.mp4']
subprocess.run(cmd,check=True)
print(subprocess.run(['ffprobe','-v','error','-show_entries','format=duration,size','-of','csv=p=0','polo-demo-voice.mp4'],capture_output=True,text=True).stdout)
