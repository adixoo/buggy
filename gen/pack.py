import numpy as np,cv2,json
rng=np.random.default_rng(5)
A='/home/claude/src_assets/enviro/package/asset/';B='/home/claude/src_assets/b/'
# ---- maps
N=1024
H=np.fromfile('gen/h.raw',np.float32).reshape(N,N);S=np.fromfile('gen/sed.raw',np.float32).reshape(N,N)
def hpng(H,b,f):
    q=np.clip((H+20)/200*65535,0,65535).astype(np.uint16);im=np.dstack([b,(q&255).astype(np.uint8),(q>>8).astype(np.uint8)]);cv2.imwrite(f,im)
sd=np.clip(cv2.GaussianBlur(S,(0,0),1.2)*.55,0,1)
hpng(H,(np.round(sd*31)*8).astype(np.uint8),'public/a/height.png')
F=np.fromfile('gen/far.raw',np.float32).reshape(512,512);fm=np.fromfile('gen/fmaps.raw',np.uint8).reshape(512,512,3)
hpng(F,(fm[:,:,0]//8*8),'public/a/far.png')
m=np.fromfile('gen/maps.raw',np.uint8).reshape(2048,2048,3)
gy,gx=np.gradient(cv2.GaussianBlur(H,(0,0),1.0));lap=cv2.Laplacian(cv2.GaussianBlur(H,(0,0),1.5),cv2.CV_32F);cur=np.clip(.5+lap*.35,0,1)
m=np.dstack([(cv2.resize(cur,(2048,2048))*255).astype(np.uint8),m[:,:,1],cv2.GaussianBlur(m[:,:,0],(0,0),.8)])
cv2.imwrite('public/a/maps.jpg',m,[cv2.IMWRITE_JPEG_QUALITY,92,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444])
# ---- ground layers
def rd(f,g=False):
    im=cv2.imread(f,0 if g else 1);return cv2.resize(im,(1024,1024),interpolation=cv2.INTER_AREA).astype(np.float32)/255
lin=lambda x:x**2.2
def hp(x,s):return x-cv2.GaussianBlur(cv2.copyMakeBorder(x,128,128,128,128,cv2.BORDER_WRAP),(0,0),s)[128:-128,128:-128]
def norm(x):
    a,b=np.percentile(x,[1,99]);return np.clip((x-a)/(b-a),0,1)
o=B+'meshes/Demos/UnderWaterScene/ground/';R=B+'textures/rockyGround_'
def ph(n,ao='ao'):
    p=A+n+'_2k_jpg/'+n+'_';return p+'diff_2k.jpg',p+'nor_2k.jpg',p+'rough_2k.jpg',p+ao+'_2k.jpg'
g=ph('rock_05');d=rd(A+'rock_05_2k_jpg/rock_05_disp_2k.jpg',1);n=rd(g[1]);print('rock_05 GL corr',np.corrcoef((n[:,:,1]-.5).ravel(),np.gradient(d,axis=0).ravel())[0,1],np.corrcoef((n[:,:,2]-.5).ravel(),-np.gradient(d,axis=1).ravel())[0,1])
def chk(name,n,h):print(name,'G',round(np.corrcoef(n[:,:,1].ravel(),np.gradient(h,axis=0).ravel())[0,1],2),'R',round(np.corrcoef(n[:,:,2].ravel(),-np.gradient(h,axis=1).ravel())[0,1],2))
L=[('sand',o+'baseColor.jpg',o+'normal.jpg',.92,None,(.735,.56,.40)),
('scrub',)+ph('forrest_ground_03','AO')+((.62,.485,.36),),
('gravel',R+'basecolor.png',R+'normal.png',R+'metalRough.png',None,(.655,.53,.42)),
('stone',)+ph('sandstone_cracks','AO')+((.77,.54,.375),),
('rock',)+ph('rock_05')+((.56,.40,.305),)]
for nm,c,no,r,ao,mean in L:
    C=lin(rd(c));n=rd(no)
    if nm in('sand','gravel'):n[:,:,1]=1-n[:,:,1]   # DirectX -> OpenGL normals
    a=rd(ao,1) if ao else np.ones((1024,1024),np.float32)
    ro=np.full((1024,1024),r,np.float32) if isinstance(r,float) else (rd(r)[:,:,1] if 'metalRough' in r else rd(r,1))
    lum=C.mean(2);h=.6*norm(hp(lum,24))+.4*norm(a) if ao else norm(hp(lum,24))
    chk(nm,n,cv2.GaussianBlur(lum if not ao else a,(0,0),1))
    C=hp(C,150)+C.mean((0,1))                       # drop large blotches, they show as tiling
    C=C*(lin(np.array(mean[::-1]))/C.mean((0,1)));C*=(.35+.65*a)[...,None]
    q=[cv2.IMWRITE_JPEG_QUALITY,88,cv2.IMWRITE_JPEG_SAMPLING_FACTOR,cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]
    cv2.imwrite(f'public/a/{nm}_c.jpg',(np.clip(C,0,1)**(1/2.2)*255).astype(np.uint8),q)
    cv2.imwrite(f'public/a/{nm}_n.jpg',(np.dstack([ro,n[:,:,1],n[:,:,2]])*255).astype(np.uint8),q)
    cv2.imwrite(f'public/a/{nm}_h.jpg',(h*255).astype(np.uint8),[cv2.IMWRITE_JPEG_QUALITY,85])
t=json.load(open('gen/track.json'));json.dump(t,open('src/track.json','w'))
print('sun',open('gen/sun.txt').read())
