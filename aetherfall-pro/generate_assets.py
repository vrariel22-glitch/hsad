import os, math, random, wave, struct
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance

ROOT = Path(__file__).resolve().parent
AS = ROOT / 'public' / 'assets'
AS.mkdir(parents=True, exist_ok=True)
random.seed(42)

def add_noise_rgb(base, amount=35, scale=1):
    arr = np.array(base).astype(np.int16)
    noise = np.random.default_rng(123).normal(0, amount, arr.shape[:2] + (1,))
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    return Image.fromarray(arr, 'RGB')

def biome_tile(w,h,palette, detail_seed):
    rng=np.random.default_rng(detail_seed)
    y=np.linspace(0,1,h)[:,None]
    x=np.linspace(0,1,w)[None,:]
    base=np.zeros((h,w,3),dtype=np.float32)
    for i, col in enumerate(palette[:3]):
        weight=np.sin((x*(i+1)*2.7+y*(i+2)*3.1+detail_seed)*math.pi)*0.5+0.5
        weight=(weight + rng.random((h,w))*0.35)/(1.35)
        base += weight[...,None]*np.array(col,dtype=np.float32)
    base /= 1.75
    # layered pseudo texture
    for freq, amp in [(9,24),(23,16),(61,8)]:
        noise=rng.random((h//8+2,w//8+2))
        im=Image.fromarray((noise*255).astype('uint8')).resize((w,h),Image.Resampling.BICUBIC)
        n=np.array(im).astype(np.float32)-127
        base += n[...,None]*(amp/255.0)
    vign=1-0.32*((x-.5)**2+(y-.5)**2)
    base *= vign[...,None]
    arr=np.clip(base,0,255).astype(np.uint8)
    img=Image.fromarray(arr,'RGB')
    d=ImageDraw.Draw(img,'RGBA')
    # micro details: grass blades, cracks, leaves, stones, city lines depending palette
    for _ in range(1800):
        xx=int(rng.integers(0,w)); yy=int(rng.integers(0,h)); length=int(rng.integers(2,18)); ang=float(rng.random()*math.tau)
        col=random.choice([(255,255,255,24),(0,0,0,24),(120,255,150,35),(255,220,120,24),(100,200,255,24)])
        d.line((xx,yy,xx+math.cos(ang)*length,yy+math.sin(ang)*length),fill=col,width=int(rng.integers(1,3)))
    for _ in range(260):
        xx=int(rng.integers(0,w)); yy=int(rng.integers(0,h)); rr=int(rng.integers(3,18))
        c=random.choice([(0,0,0,34),(255,255,255,20),(90,70,55,40),(80,120,90,40)])
        d.ellipse((xx-rr,yy-rr,xx+rr,yy+rr),fill=c)
    return img.filter(ImageFilter.UnsharpMask(radius=1, percent=125, threshold=2))

biomes=[
    [(36,74,44),(59,125,66),(22,43,36)], # forest
    [(12,18,31),(25,34,64),(67,40,86)], # neon
    [(205,231,246),(148,182,210),(235,245,255)], # snow
    [(70,22,14),(139,45,20),(234,92,36)], # volcano
    [(178,134,76),(220,171,95),(106,80,52)], # desert
    [(22,46,38),(38,74,57),(14,30,28)], # swamp
    [(78,75,65),(114,109,93),(42,44,43)], # ruins
    [(36,45,76),(60,78,125),(21,28,53)], # cave
    [(57,57,65),(89,85,92),(35,36,43)], # keep
    [(20,64,88),(52,125,148),(220,190,130)], # coast
    [(34,34,40),(72,78,88),(25,24,27)], # factory
    [(255,179,212),(184,118,161),(76,88,78)], # sakura
]
print('Generating terrain atlas...')
TW,TH=4096,3072
terrain=Image.new('RGB',(TW,TH))
for i,pal in enumerate(biomes):
    tile=biome_tile(1024,1024,pal,900+i*31)
    # add unique landmarks
    d=ImageDraw.Draw(tile,'RGBA')
    if i==1:
        for x in range(40,1024,105):
            d.line((x,0,x+random.randint(-80,80),1024),fill=(80,240,255,65),width=5)
            d.line((x+40,0,x-20,1024),fill=(255,60,180,45),width=3)
    if i==3:
        for _ in range(40):
            x=random.randint(0,1024); y=random.randint(0,1024); r=random.randint(18,70)
            d.ellipse((x-r,y-r,x+r,y+r),fill=(255,90,25,80),outline=(255,190,60,90),width=3)
    if i==6:
        for _ in range(60):
            x=random.randint(0,980); y=random.randint(0,980); w=random.randint(30,130); h=random.randint(12,50)
            d.rounded_rectangle((x,y,x+w,y+h),radius=5,fill=(80,78,68,80),outline=(200,200,170,36))
    terrain.paste(tile,((i%4)*1024,(i//4)*1024))
terrain.save(AS/'terrain_atlas.jpg',quality=91,optimize=True,progressive=True)

print('Generating UI atlas...')
ui=Image.new('RGB',(2048,2048),(8,12,25))
d=ImageDraw.Draw(ui,'RGBA')
for i in range(400):
    x=random.randint(0,2048); y=random.randint(0,2048); r=random.randint(30,220)
    col=random.choice([(85,231,255,18),(178,133,255,18),(255,84,112,13),(255,209,102,11)])
    d.ellipse((x-r,y-r,x+r,y+r),fill=col)
for i in range(240):
    x=random.randint(0,2048); y=random.randint(0,2048); w=random.randint(80,360); h=random.randint(20,160)
    d.rounded_rectangle((x,y,x+w,y+h),radius=random.randint(8,24),outline=(180,220,255,random.randint(15,50)),fill=(255,255,255,random.randint(3,12)))
for i in range(1200):
    x=random.randint(0,2048); y=random.randint(0,2048)
    d.point((x,y),fill=(255,255,255,random.randint(40,180)))
ui=ui.filter(ImageFilter.GaussianBlur(.25))
ui.save(AS/'ui_atlas.jpg',quality=90,optimize=True,progressive=True)

def draw_sprite_character(draw, cx, cy, scale, race, cls, skin, hairc, cloth, metal, eye, frame=0):
    s=scale; walk=math.sin(frame/3*math.tau)*8*s
    # shadow
    draw.ellipse((cx-38*s,cy+62*s,cx+38*s,cy+82*s),fill=(0,0,0,80))
    # aura
    aura=random.choice([(85,231,255,45),(178,133,255,45),(255,84,112,38),(255,209,102,35)])
    draw.ellipse((cx-50*s,cy-116*s,cx+50*s,cy+82*s),outline=aura,width=max(1,int(5*s)))
    # cape/tail
    if cls in ['ronin','mystic','shadow']:
        draw.polygon([(cx-20*s,cy-70*s),(cx-55*s,cy+55*s),(cx,cy+40*s),(cx+24*s,cy-70*s)],fill=(20,26,65,185))
    if race=='kitsune':
        for off in [-16,0,16]: draw.ellipse((cx-48*s+off*s,cy-35*s,cx-18*s+off*s,cy+70*s),fill=(220,122,55,210))
    # legs
    draw.line((cx-12*s,cy+5*s,cx-22*s+walk,cy+62*s),fill=(18,22,34,255),width=int(14*s))
    draw.line((cx+12*s,cy+5*s,cx+22*s-walk,cy+62*s),fill=(18,22,34,255),width=int(14*s))
    draw.line((cx-12*s,cy+5*s,cx-22*s+walk,cy+55*s),fill=metal,width=int(8*s))
    draw.line((cx+12*s,cy+5*s,cx+22*s-walk,cy+55*s),fill=metal,width=int(8*s))
    # torso
    draw.rounded_rectangle((cx-30*s,cy-75*s,cx+30*s,cy+10*s),radius=int(15*s),fill=cloth,outline=(230,240,255,80),width=max(1,int(2*s)))
    draw.polygon([(cx-23*s,cy-65*s),(cx+23*s,cy-65*s),(cx+14*s,cy-8*s),(cx-14*s,cy-8*s)],fill=metal+(255,) if len(metal)==3 else metal)
    draw.rectangle((cx-22*s,cy-32*s,cx+22*s,cy-25*s),fill=(0,0,0,50))
    # arms
    draw.line((cx-28*s,cy-58*s,cx-54*s-walk,cy-12*s),fill=skin,width=int(12*s))
    draw.line((cx+28*s,cy-58*s,cx+54*s+walk,cy-12*s),fill=skin,width=int(12*s))
    # weapon
    if cls=='ranger':
        draw.arc((cx+38*s,cy-50*s,cx+98*s,cy+26*s),-70,70,fill=(145,91,48,255),width=int(4*s))
        draw.line((cx+68*s,cy-48*s,cx+68*s,cy+25*s),fill=(230,250,255,180),width=max(1,int(1*s)))
    elif cls=='mystic':
        draw.line((cx+52*s,cy-12*s,cx+95*s,cy-18*s),fill=(225,235,255,255),width=int(5*s))
        draw.ellipse((cx+90*s,cy-30*s,cx+116*s,cy-4*s),fill=(178,133,255,230))
    elif cls=='engineer':
        draw.rounded_rectangle((cx+48*s,cy-26*s,cx+100*s,cy-5*s),radius=int(6*s),fill=(50,58,70,255))
        draw.rectangle((cx+86*s,cy-19*s,cx+105*s,cy-12*s),fill=(85,231,255,220))
    else:
        draw.line((cx+52*s,cy-14*s,cx+118*s,cy-26*s),fill=(235,245,255,255),width=int(7*s))
        draw.rectangle((cx+43*s,cy-20*s,cx+64*s,cy-8*s),fill=(255,209,102,255))
    # head/neck
    draw.rounded_rectangle((cx-10*s,cy-92*s,cx+10*s,cy-70*s),radius=int(6*s),fill=skin)
    draw.ellipse((cx-28*s,cy-132*s,cx+28*s,cy-72*s),fill=skin,outline=(0,0,0,60))
    if race=='elf':
        draw.polygon([(cx-21*s,cy-112*s),(cx-54*s,cy-127*s),(cx-25*s,cy-96*s)],fill=skin)
        draw.polygon([(cx+21*s,cy-112*s),(cx+54*s,cy-127*s),(cx+25*s,cy-96*s)],fill=skin)
    if race=='orc':
        draw.polygon([(cx-12*s,cy-83*s),(cx-5*s,cy-65*s),(cx,cy-84*s)],fill=(245,245,220,255))
        draw.polygon([(cx+12*s,cy-83*s),(cx+5*s,cy-65*s),(cx,cy-84*s)],fill=(245,245,220,255))
    if race=='automaton':
        draw.rounded_rectangle((cx-24*s,cy-123*s,cx+24*s,cy-86*s),radius=int(5*s),outline=(85,231,255,200),width=int(2*s))
        draw.rectangle((cx-16*s,cy-109*s,cx+16*s,cy-102*s),fill=(85,231,255,220))
    # hair/helmet
    if frame%2==0: draw.pieslice((cx-30*s,cy-142*s,cx+30*s,cy-96*s),180,360,fill=hairc)
    else: draw.polygon([(cx-28*s,cy-112*s),(cx-12*s,cy-148*s),(cx+24*s,cy-124*s),(cx+19*s,cy-94*s),(cx,cy-110*s)],fill=hairc)
    # eyes/mouth
    draw.ellipse((cx-12*s,cy-106*s,cx-4*s,cy-95*s),fill=(10,20,30,255)); draw.ellipse((cx+4*s,cy-106*s,cx+12*s,cy-95*s),fill=(10,20,30,255))
    draw.ellipse((cx-9*s,cy-103*s,cx-5*s,cy-99*s),fill=eye); draw.ellipse((cx+7*s,cy-103*s,cx+11*s,cy-99*s),fill=eye)
    draw.arc((cx-8*s,cy-90*s,cx+9*s,cy-80*s),0,180,fill=(90,35,35,180),width=max(1,int(2*s)))

print('Generating character atlas...')
char=Image.new('RGBA',(2048,2048),(0,0,0,0)); d=ImageDraw.Draw(char,'RGBA')
races=['human','elf','orc','dwarf','kitsune','automaton']; classes=['ronin','guardian','mystic','ranger','shadow','engineer']
skins={'human':(216,184,138,255),'elf':(238,208,168,255),'orc':(120,166,88,255),'dwarf':(196,126,75,255),'kitsune':(230,150,82,255),'automaton':(176,194,216,255)}
hairs=[(48,32,23,255),(221,196,119,255),(120,45,35,255),(40,50,70,255)]
cloths=[(52,87,255,255),(125,62,180,255),(150,40,60,255),(45,130,88,255),(60,70,80,255),(210,140,60,255)]
for i,r in enumerate(races):
  for f in range(4):
    x=(f+i%2*4)*256+128; y=(i//2)*512+180+(i%2)*256
    draw_sprite_character(d,x,y,1.05,r,classes[(i+f)%len(classes)],skins[r],hairs[(i+f)%4],cloths[(i+f)%len(cloths)],(205,220,235,255),(120,235,255,255),f)
char=char.filter(ImageFilter.UnsharpMask(radius=1,percent=130,threshold=2))
char.save(AS/'character_atlas.png',optimize=True)

print('Generating monster atlas...')
mon=Image.new('RGBA',(1024,512),(0,0,0,0)); d=ImageDraw.Draw(mon,'RGBA')
def monster_tile(i,kind,color):
    ox=(i%4)*256+128; oy=(i//4)*256+160; s=1.15
    d.ellipse((ox-60,oy+45,ox+60,oy+75),fill=(0,0,0,75))
    if kind=='spider':
        for a in np.linspace(-2.6,-.5,4): d.line((ox,oy,ox+math.cos(a)*85,oy+math.sin(a)*48),fill=(28,20,25,255),width=9)
        for a in np.linspace(.5,2.6,4): d.line((ox,oy,ox+math.cos(a)*85,oy+math.sin(a)*48),fill=(28,20,25,255),width=9)
        d.ellipse((ox-45,oy-38,ox+45,oy+45),fill=color,outline=(255,255,255,50))
    elif kind=='wolf':
        d.polygon([(ox-74,oy-10),(ox-20,oy-65),(ox+65,oy-42),(ox+78,oy+24),(ox-20,oy+38)],fill=color)
        d.polygon([(ox-45,oy-52),(ox-30,oy-100),(ox-10,oy-55)],fill=(90,20,25,255))
        d.polygon([(ox+20,oy-55),(ox+38,oy-100),(ox+54,oy-48)],fill=(90,20,25,255))
    else:
        d.ellipse((ox-48,oy-78,ox+48,oy+45),fill=color,outline=(0,0,0,90),width=3)
        d.ellipse((ox-32,oy-122,ox+32,oy-66),fill=tuple(min(255,int(c*1.15)) for c in color[:3])+(255,),outline=(0,0,0,100),width=2)
        d.line((ox-38,oy-28,ox-80,oy+28),fill=color,width=15)
        d.line((ox+38,oy-28,ox+80,oy+28),fill=color,width=15)
        d.line((ox-18,oy+30,ox-32,oy+78),fill=(35,30,34,255),width=15)
        d.line((ox+18,oy+30,ox+32,oy+78),fill=(35,30,34,255),width=15)
    d.ellipse((ox-18,oy-92,ox-8,oy-80),fill=(0,0,0,255)); d.ellipse((ox+8,oy-92,ox+18,oy-80),fill=(0,0,0,255))
    d.ellipse((ox-15,oy-90,ox-10,oy-84),fill=(255,70,80,255)); d.ellipse((ox+11,oy-90,ox+16,oy-84),fill=(255,70,80,255))
    # highlights
    d.arc((ox-30,oy-105,ox+30,oy-72),180,360,fill=(255,255,255,60),width=3)
for i,(kind,col) in enumerate([('wolf',(130,32,35,255)),('goblin',(94,145,70,255)),('specter',(145,160,235,180)),('brute',(156,105,68,255)),('spider',(62,58,72,255)),('knight',(120,125,140,255))]): monster_tile(i,kind,col)
mon=mon.filter(ImageFilter.UnsharpMask(radius=1,percent=140,threshold=2))
mon.save(AS/'monsters_atlas.png',optimize=True)

print('Generating bosses atlas...')
boss=Image.new('RGBA',(1536,512),(0,0,0,0)); d=ImageDraw.Draw(boss,'RGBA')
def boss_draw(idx,theme):
    ox=idx*512+256; oy=315
    if theme=='drake':
        d.polygon([(ox-180,oy-60),(ox-40,oy-190),(ox+10,oy-40)],fill=(110,30,24,235)); d.polygon([(ox+180,oy-60),(ox+40,oy-190),(ox-10,oy-40)],fill=(110,30,24,235))
        d.ellipse((ox-120,oy-175,ox+120,oy+80),fill=(170,55,35,255),outline=(255,180,90,80),width=5)
        d.ellipse((ox-70,oy-250,ox+70,oy-135),fill=(210,80,45,255),outline=(0,0,0,90),width=4)
        d.polygon([(ox-45,oy-235),(ox-120,oy-285),(ox-70,oy-210)],fill=(70,20,20,255)); d.polygon([(ox+45,oy-235),(ox+120,oy-285),(ox+70,oy-210)],fill=(70,20,20,255))
    elif theme=='titan':
        d.ellipse((ox-150,oy-170,ox+150,oy+110),fill=(50,45,55,255),outline=(170,190,210,90),width=6)
        d.rounded_rectangle((ox-85,oy-285,ox+85,oy-145),radius=35,fill=(70,68,76,255),outline=(255,255,255,70),width=5)
        for a in range(8):
            x=ox-140+a*40; d.polygon([(x,oy-120),(x+25,oy-180),(x+60,oy-120)],fill=(25,23,28,240))
    else:
        d.polygon([(ox,oy-295),(ox-150,oy+90),(ox+150,oy+90)],fill=(42,25,62,245))
        d.ellipse((ox-85,oy-230,ox+85,oy-90),fill=(120,82,170,255),outline=(255,255,255,70),width=4)
        d.ellipse((ox-58,oy-285,ox+58,oy-190),fill=(190,160,240,255))
        d.arc((ox-100,oy-310,ox+100,oy-210),200,340,fill=(255,209,102,255),width=8)
    d.ellipse((ox-200,oy+70,ox+200,oy+130),fill=(0,0,0,80))
    d.ellipse((ox-30,oy-220,ox-12,oy-202),fill=(0,0,0,255)); d.ellipse((ox+12,oy-220,ox+30,oy-202),fill=(0,0,0,255))
    d.ellipse((ox-24,oy-216,ox-16,oy-208),fill=(255,84,112,255)); d.ellipse((ox+16,oy-216,ox+24,oy-208),fill=(255,84,112,255))
    d.arc((ox-32,oy-190,ox+32,oy-165),0,180,fill=(0,0,0,200),width=5)
for i,t in enumerate(['drake','titan','queen']): boss_draw(i,t)
boss=boss.filter(ImageFilter.UnsharpMask(radius=1,percent=125,threshold=2))
boss.save(AS/'bosses_atlas.png',optimize=True)

print('Generating effects and icons...')
eff=Image.new('RGBA',(2048,2048),(0,0,0,0)); d=ImageDraw.Draw(eff,'RGBA')
for i in range(320):
    x=random.randint(0,2048); y=random.randint(0,2048); r=random.randint(12,120)
    col=random.choice([(85,231,255,90),(178,133,255,85),(255,84,112,70),(255,209,102,65),(124,255,178,70)])
    d.ellipse((x-r,y-r,x+r,y+r),outline=col,width=random.randint(2,8))
    if random.random()<.45: d.line((x-r,y,x+r,y),fill=col,width=random.randint(1,5))
eff=eff.filter(ImageFilter.GaussianBlur(.15))
eff.save(AS/'effects_atlas.png',optimize=True)

icons=Image.new('RGBA',(1024,1024),(0,0,0,0)); d=ImageDraw.Draw(icons,'RGBA')
for i in range(64):
    x=(i%8)*128+64; y=(i//8)*128+64
    col=random.choice([(85,231,255,255),(178,133,255,255),(255,84,112,255),(255,209,102,255),(124,255,178,255)])
    d.rounded_rectangle((x-46,y-46,x+46,y+46),radius=18,fill=(12,18,36,230),outline=col,width=3)
    if i%5==0: d.polygon([(x,y-35),(x+18,y-5),(x+34,y+32),(x,y+16),(x-34,y+32),(x-18,y-5)],fill=col)
    elif i%5==1: d.ellipse((x-28,y-28,x+28,y+28),fill=col)
    elif i%5==2: d.line((x-28,y+30,x+34,y-34),fill=col,width=10); d.rectangle((x-36,y+25,x-12,y+43),fill=(255,255,255,180))
    elif i%5==3: d.arc((x-35,y-35,x+35,y+35),-75,75,fill=col,width=8); d.line((x+14,y-31,x+14,y+31),fill=(255,255,255,180),width=2)
    else: d.rounded_rectangle((x-28,y-18,x+28,y+18),radius=8,fill=col)
icons.save(AS/'icons_atlas.png',optimize=True)

print('Generating ambient wav...')
sr=44100; dur=22.0; t=np.linspace(0,dur,int(sr*dur),endpoint=False)
rng=np.random.default_rng(7)
# fantasy ambient: low drones, wind, chimes
waveform=(0.16*np.sin(2*np.pi*55*t)+0.08*np.sin(2*np.pi*82.4*t)+0.05*np.sin(2*np.pi*110*t))
waveform += 0.025*rng.normal(0,1,len(t))
for chime_t in np.arange(1.0,dur,2.7):
    idx=int(chime_t*sr); ln=int(sr*1.2)
    if idx+ln<len(t):
        env=np.exp(-np.linspace(0,5,ln))
        waveform[idx:idx+ln]+=0.11*np.sin(2*np.pi*(660+rng.integers(-120,180))*np.arange(ln)/sr)*env
# fade loop friendly
waveform *= 0.6
waveform=np.clip(waveform,-1,1)
with wave.open(str(AS/'ambient_pack.wav'),'wb') as wf:
    wf.setnchannels(2); wf.setsampwidth(2); wf.setframerate(sr)
    for v in waveform:
        iv=int(v*32767); wf.writeframesraw(struct.pack('<hh',iv,iv))

print('Assets done')
