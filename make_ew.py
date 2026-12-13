from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import math,json,wave,subprocess,sys,shutil,functools
from concurrent.futures import ThreadPoolExecutor
D=Path('dist/client')
rows=json.loads((D/'catalog.js').read_text('utf8').split('=',1)[1])[54:]
ff=shutil.which('ffmpeg') or str(next(Path('../reel-tools/imageio_ffmpeg/binaries').glob('*.exe')))
@functools.lru_cache(None)
def font(sz):return ImageFont.truetype('C:/Windows/Fonts/msjhbd.ttc',sz)
def lines(s,n):
 out=[]
 while len(s)>n:
  j=n
  if s[j] in '。，、？！「」':j+=1
  out.append(s[:j]);s=s[j:]
 return out+[s]
def make(row):
 id,title,_,desc=row[:4]
 n=int(id[2:])
 audio='../ew-narration/'+id+'.wav'
 with wave.open(audio) as w:duration=w.getnframes()/w.getframerate()+.5
 fps=12;count=math.ceil(duration*fps)
 a,b=['#69e6d4','#ffbb69'],['#9ac4ff','#ff91ae']
 c,e=[a,b,['#c2b0ff','#68ede0'],['#90ebae','#ffc885']][n%4]
 ink='#0b1c32';dim='#28415b';white='#f1f8ff'
 base=Image.new('RGB',(540,960),ink)
 pen=ImageDraw.Draw(base)
 for x in range(20,540,25):
  for y in range(245,666,25):pen.ellipse((x,y,x+2,y+2),dim)
 pen.text((35,67),'知識放映室    /    電磁與科技',font=font(20),fill=c,anchor='lm')
 pen.text((505,67),id,font=font(21),fill=white,anchor='rm')
 pen.line((35,102,505,102),dim,2)
 pen.text((270,166),title,font=font(min(44,465//len(title))),fill=white,anchor='mm')
 pen.rounded_rectangle((30,693,510,875),radius=24,fill='#152e47')
 caps=[s+'。' for s in desc.split('。') if s]
 pages=[]
 for s in caps:
  page=base.copy();d=ImageDraw.Draw(page)
  ll=lines(s,15)
  for j,line in enumerate(ll):d.text((270,782+(j-(len(ll)-1)/2)*42),line,font=font(27),fill=white,anchor='mm')
  pages.append(page)
 def frame(t):
  idx=0 if len(caps)<2 or t<(len(title)+len(caps[0])+1)/(len(title)+len(desc)+1) else 1
  im=pages[idx].copy();d=ImageDraw.Draw(im)
  def dot(x,y,r,col):d.ellipse((x-r,y-r,x+r,y+r),col)
  def ring(x,y,r,col,width=2):d.ellipse((x-r,y-r,x+r,y+r),outline=col,width=width)
  def path(points,col,w=3):d.line(points,fill=col,width=w,joint='curve')
  def box(x,y,w,h,col):d.rounded_rectangle((x,y,x+w,y+h),radius=8,fill=col)
  def label(x,y,s):d.text((x,y),s,font=font(20),anchor='mm',fill=white)
  u=t*math.tau;sn=math.sin;cs=math.cos
  if n in [2,7,12,13,19,21,23,25,26,27,28,30,38,42,51,52,56]:
   for k in range(26):dot(52+k*43%440,256+(k*k*67+n*35)%370,1.8,white)
   dot(270,445,112,'#1c5a83')
   for j in range(-2,3):
    x=j*39
    d.ellipse((270-abs(x)-20,334,270+abs(x)+20,556),outline='#5089ab',width=2)
    h=math.sqrt(110**2-x*x)
    path([(270-h,445+x),(270+h,445+x)],'#5089ab',2)
   def orbit(v):return (270+198*cs(v),445+119*sn(v)-65*cs(v))
   path([orbit(i*.032) for i in range(199)],c,3)
   x,y=orbit(u*1.5+n*.6)
   path([(x,y),(270,445)],e)
   for h in [-43,15]:box(x+h,y-8,28,16,c)
   box(x-12,y-16,24,32,e)
   dot(270,445,5,e)
  elif n in [14,15,29,31,37,40,44,50]:
   m=11+2*(n%4);size=326/m
   for j in range(m):
    for k in range(m):
     v=sn(k*.54+n)+cs(j*.48+n)+sn((j+k)*.25+u)
     x=107+size*k;y=278+size*j
     d.rectangle((x,y,x+size-2,y+size-2),fill=['#184369','#277496','#42a49f',c,e][min(4,max(0,int(2.6+v)))])
   y=278+(t*3%1)*326;path([(98,y),(442,y)],white)
  elif n in [18,24,35,41,45,49]:
   for k in range(3):
    angle=k*math.pi/3+.2
    def pt(q):return (270+183*cs(q)*cs(angle)-65*sn(q)*sn(angle),445+183*cs(q)*sn(angle)+65*sn(q)*cs(angle))
    path([pt(j*.032) for j in range(199)],c,3)
    dot(*pt(u*3+k*2+n),10,e)
   dot(270,445,25,e);ring(270,445,40+6*sn(u*6),white)
  elif n in [1,3,8,22,36,47,54,55,57]:
   for k in range(6):
    x=75+k*78;y=455+85*sn(k*1.4+n)
    if k:
     path([(px,py),(x,y)],c)
     f=t*5%1;dot(px*(1-f)+x*f,py*(1-f)+y*f,6,e)
    ring(x,y,28,c);dot(x,y,12+4*sn(u*4+k),e if k==int(t*6) else c)
    px,py=x,y
   for k in range(5):box(72+k*82,592,68,9,c if k/5<t else dim)
  elif n in [5,9,10,16,17,34,39,48,58]:
   for k in [0,1]:
    x=135+k*270
    for j in range(3):
     radius=28+((t*4+j/3+k*.5)%1)*98
     ring(x,443,radius,c if k==0 else e,3)
    dot(x,443,18,c if not k else e)
   path([(135,443),(405,443)],white,2)
   dot(135+270*(t*4%1),443,8,white)
  else:
   for k in range(3):
    y=320+k*125
    path([(50,y),(490,y)],dim,2)
    freq=2+k+n%3
    def yy(x):return y+45*sn(freq*(x-50)/440*math.tau-u*4)
    path([(x,yy(x)) for x in range(50,491,2)],[c,white,e][k],4)
    x=50+440*(t*2%1);dot(x,yy(x),8,e)
  path([(38,910),(502,910)],dim,5);path([(38,910),(38+464*t,910)],c,5)
  return im
 frame(.18).save(D/(id+'.jpg'),quality=91)
 p=subprocess.Popen([ff,'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','540x960','-r',str(fps),'-i','-','-i',audio,'-c:v','libx264','-threads','2','-preset','veryfast','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-b:a','64k','-movflags','+faststart',str(D/(id+'.mp4'))],stdin=subprocess.PIPE)
 for i in range(count):p.stdin.write(frame(i/count).tobytes())
 p.stdin.close()
 assert p.wait()==0
 print(id,round(duration,1),flush=True)
with ThreadPoolExecutor(3) as pool:list(pool.map(make,rows))

