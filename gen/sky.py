# Turns the CC0 Poly Haven sky into a sharper 4k upper dome + finds the sun
import cv2,numpy as np
S='/home/claude/src_assets/b/ibl/evening_road_01_puresky_1k.hdr'
im=cv2.imread(S,-1)[:,:,::-1].copy(); h,w,_=im.shape
L=im.sum(2); y,x=np.unravel_index(cv2.GaussianBlur(L,(0,0),2).argmax(),L.shape)
u,v=(x+.5)/w,(y+.5)/h; el=np.pi*(.5-v); phi=(u-.5)*2*np.pi
print('size',w,h,'sun uv',u,v,'el',np.degrees(el)); 
el2=np.radians(23.0); sun=np.array([np.cos(phi)*np.cos(el2),np.sin(el2),np.sin(phi)*np.cos(el2)]); np.savetxt('gen/sun.txt',sun[None],fmt='%.5f')
W,H=4096,2048
im=im/np.median(L[:h//2])*3*.55
im=np.minimum(im,14)
wr=np.concatenate([im[:,-16:],im,im[:,:16]],1).astype(np.float32)
up=cv2.resize(wr,None,fx=4,fy=4,interpolation=cv2.INTER_CUBIC)[:H//2+40,64:64+W]; up=np.maximum(up,0.001)
# add fractal detail where there is cloud (low saturation, bright)
rng=np.random.default_rng(3); det=np.zeros(up.shape[:2],np.float32)
for s,a in((3,.5),(6,.8),(12,1),(24,.8)):
    n=rng.normal(size=(up.shape[0]//s+2,W//s)).astype(np.float32); n=np.concatenate([n,n[:,:2]],1); n=cv2.resize(n,None,fx=s,fy=s,interpolation=cv2.INTER_CUBIC)[:up.shape[0],:W]; det+=a*n
mx=up.max(2);sat=(mx-up.min(2))/mx; cloud=np.clip((.42-sat)/.3,0,1)*np.clip((np.arange(up.shape[0])[::-1]-60)/200,0,1)[:,None]
lum=up.mean(2); edge=np.abs(lum-cv2.GaussianBlur(lum,(0,0),14))/(lum+.05); edge=cv2.GaussianBlur(np.clip(edge*5,0,1),(0,0),6)
up*=np.exp(.045*det*cloud*(.25+edge))[...,None]
bl=cv2.GaussianBlur(up,(0,0),5); up=np.clip(np.maximum(up+(up-bl)*.8,bl*.72),0.02,14)
up=up[:H//2]
enc=(up/(1+up))**(1/2.2)*255+rng.uniform(-.5,.5,up.shape)
cv2.imwrite('public/a/sky.jpg',np.clip(enc,0,255).astype(np.uint8)[:,:,::-1],[cv2.IMWRITE_JPEG_QUALITY,90])
hz=up[-60:-10].reshape(50,-1,W//8,3).mean((0,1)) if 0 else up[-60:-10].mean(0).reshape(8,-1,3).mean(1); print('horizon',np.round(hz,2))
