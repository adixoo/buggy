import numpy as np,cv2,json
N=1024;H=np.fromfile('gen/h.raw',np.float32).reshape(N,N);m=np.fromfile('gen/maps.raw',np.uint8).reshape(2048,2048,3)
m=cv2.resize(m,(1024,1024),interpolation=cv2.INTER_AREA)
gz,gx=np.gradient(H,1.5);s=np.hypot(gx,gz);n=1/np.sqrt(1+s*s)
sun=np.loadtxt('gen/sun.txt');l=np.clip((-gx*sun[0]+sun[1]-gz*sun[2])*n,0,1)
im=(l*m[:,:,0]/255*2.0+.45*m[:,:,1]/255);im=np.clip(im,0,1)[...,None]*np.array([90,150,215]);im=im.astype(np.uint8).copy()
t=json.load(open('gen/track.json'));p=np.array(t['p']).reshape(-1,6)
for i,q in enumerate(p):
    c=(int(q[0]/1.5+512),int(q[1]/1.5+512))
    r=min(1,abs(q[4])*30); cv2.circle(im,c,1,(0,int(255*(1-r)),int(255*r)),-1)
    if i%50==0: cv2.putText(im,str(int(i*t['step'])),c,0,.38,(255,255,255),1)
cv2.imwrite('/tmp/relief.jpg',im)
sk=cv2.imread('public/a/sky.jpg');cv2.imwrite('/tmp/sk.jpg',sk[:,1400:3400])
y=p[:,2];print('grade max',np.abs(np.diff(y)/t['step']).max(),'y',y.min(),y.max(),'kmax',np.abs(p[:,4]).max())
