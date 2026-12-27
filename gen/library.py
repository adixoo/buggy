# Turns the downloaded Pixabay recordings (gen/raw/*.mp3) into the game's loops and one-shots.
import numpy as np,subprocess,sys,wave,os
SR=32000;RAW='gen/raw/';OUT='public/a/'
def rd(n):
    b=subprocess.run(['ffmpeg','-v','error','-i',RAW+n+'.mp3','-ac','1','-ar',str(SR),'-f','f32le','-'],capture_output=True).stdout;return np.frombuffer(b,np.float32).astype(np.float64)
def wr(n,x,peak=.85):
    x=x-x.mean();x=x/np.abs(x).max()*peak;w=wave.open(OUT+n+'.wav','wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((x*32767).astype('<i2').tobytes());w.close();print('%-10s %.2fs rms %.1f dB'%(n,len(x)/SR,20*np.log10(np.sqrt((x**2).mean()))))
def filt(x,fn):
    f=np.fft.rfftfreq(len(x),1/SR);return np.fft.irfft(np.fft.rfft(x)*fn(f),len(x))
lp=lambda c,o=4:(lambda f:1/np.sqrt(1+(f/c)**(2*o)));hp=lambda c,o=4:(lambda f:1/np.sqrt(1+(c/np.maximum(f,1e-3))**(2*o)))
def f0track(x,lo=32,hi=130,hop=.02,win=.12):
    d=8;y=filt(x,lp(900))[::d];sr=SR/d;W=int(win*sr);H=int(hop*sr);L0=int(sr/hi);L1=int(sr/lo);T=[];F=[];C=[]
    for s in range(0,len(y)-W-L1-1,H):
        a=y[s:s+W]-y[s:s+W].mean();b=y[s:s+W+L1];ea=(a*a).sum()+1e-12;r=np.correlate(b,a,'valid')[:L1+1];cs=np.cumsum(np.r_[0,b*b]);eb=cs[W:W+L1+1]-cs[:L1+1]+1e-12;r=r/np.sqrt(ea*eb);T.append(s/sr);C.append(r)
    C=np.array(C);T=np.array(T);lags=np.arange(L0,L1+1);S=C[:,L0:L1+1]
    # Viterbi over lag so the pitch cannot jump an octave
    n=len(lags);D=np.full((len(S),n),-1e9);B=np.zeros((len(S),n),int);D[0]=S[0];lf=np.log(lags);pen=22
    for i in range(1,len(S)):
        for j in range(n):
            a=max(0,j-14);b=min(n,j+15);v=D[i-1,a:b]-pen*np.abs(lf[a:b]-lf[j]);k=v.argmax();D[i,j]=v[k]+S[i,j];B[i,j]=a+k
    j=D[-1].argmax();P=[j]
    for i in range(len(S)-1,0,-1):j=B[i,j];P.append(j)
    P=np.array(P[::-1]);return T,sr/lags[P],S[np.arange(len(S)),P]
def loop(x,n,xf):
    """n samples that repeat without a seam: equal-power crossfade of the tail into the head"""
    xf=min(xf,len(x)-n);y=x[:n].copy();t=np.linspace(0,1,xf);y[:xf]=x[:xf]*np.sqrt(t)+x[n:n+xf]*np.sqrt(1-t);return y
def bestloop(x,n0,xf,per,span=.12):
    """search start and length (whole periods) for the best matching splice"""
    b=(-9,0,n0);k0=max(1,int(round(n0/per)))
    for k in range(max(1,int(k0*.72)),int(k0*1.3)+1):
        n=int(round(k*per))
        if n+xf>=len(x):continue
        for s in range(0,min(len(x)-n-xf,int(span*SR)),max(1,int(per/10))):
            a=x[s:s+xf];c=x[s+n:s+n+xf];r=(a*c).sum()/np.sqrt((a*a).sum()*(c*c).sum()+1e-12)
            if r>b[0]:b=(r,s,n)
    r,s,n=b;return loop(x[s:],n,xf),r
def steady(x,T,F,t0,t1,target):
    """warp a stretch of recording so its engine note sits at exactly one pitch"""
    t=np.arange(int(t0*SR),int(t1*SR))/SR;f=np.interp(t,T,np.convolve(np.pad(F,3,'edge'),np.ones(7)/7,'valid'));ph=np.cumsum(f)/SR/target;tt=np.arange(ph[0],ph[-1],1/SR);src=np.interp(tt,ph,t)*SR;return np.interp(src,np.arange(len(x)),x)
def lock(x,f,ks=(1,2,3,4,5,6,8),it=3):
    """remove the leftover wobble: follow the phase of the strong harmonics and re-time the sound so they stay in step"""
    for q in range(it):
        t=np.arange(len(x))/SR;num=np.zeros(len(x));den=np.zeros(len(x));bw=(9,7,5)[min(q,2)];g=np.exp(-.5*(np.fft.fftfreq(len(x),1/SR)/bw)**2)
        for k in ks:
            z=np.fft.ifft(np.fft.fft(x*np.exp(-2j*np.pi*k*f*t))*g);ph=np.unwrap(np.angle(z));a=np.abs(z);sl=np.polyfit(t,ph,1,w=a+1e-9);w=(a**2)*(np.mean(a)/(np.std(np.diff(ph))*SR/(2*np.pi)+.5))/k**.5
            d=np.gradient(ph)*SR/(2*np.pi*k);num+=w*d;den+=w
        dev=num/(den+1e-12);dev=np.clip(dev,-.05*f,.05*f);p=np.cumsum(1+dev/f);src=np.interp(np.arange(p[0],p[-1]),p,np.arange(len(x)));x=np.interp(src,np.arange(len(x)),x)
    return x
def runs(T,F,target,tol):
    ok=np.abs(np.log(F/target))<tol;best=(0,0);i=0
    while i<len(ok):
        if ok[i]:
            j=i
            while j<len(ok) and ok[j]:j+=1
            if T[j-1]-T[i]>best[1]-best[0]:best=(T[i],T[j-1])
            i=j
        i+=1
    return best
def rms(x):return x/np.sqrt((x**2).mean())
def main():
    sw,ho,cu=rd('eng_sweep'),rd('eng_hold'),rd('eng_cuda');ts,fs,_=f0track(sw);th,fh,_=f0track(ho,45,90);tc,fc,_=f0track(cu,60,95)
    hold=lock(steady(ho,th,fh,2.6,8.9,65.),65.)
    # idle: the real Barracuda ticking over
    idle=lock(steady(cu,tc,fc,15.2,22.6,75.),75.,(1,2,3,4));y,r=bestloop(filt(idle,hp(35)),int(1.7*SR),int(.12*SR),SR/75.,3.);print('idle splice',round(r,2));wr('on1100',np.tanh(rms(y)*.55),.8)
    for rpm in(2400,3120,3900,4740,5640):
        f=rpm/60;a,b=runs(ts,fs,f,.17);s=lock(steady(sw,ts,fs,a,b,f),f);h=np.interp(np.arange(0,len(hold)-2,f/65.),np.arange(len(hold)),hold) # real engine at the same note
        n=min(len(s),len(h));m=.62*rms(s[:n])+.50*rms(filt(h[:n],hp(70)));m=filt(m,lambda q:hp(38)(q)*(1+.7*np.exp(-((q-160)/110)**2))*lp(9500,1)(q))
        want=min(int(1.5*SR),int((n-.12*SR)*.72));y,r=bestloop(m,want,int(min(.10*SR,(n-want)*.5)),SR/f,1.2);print(rpm,'window %.1f-%.1fs'%(a,b),'splice',round(r,2));y=rms(y);wr('on%d'%rpm,np.tanh(y*.62),.82)
        if rpm in(2400,3900,5640):wr('off%d'%rpm,np.tanh(rms(filt(y,lp(520,2)))*.5)+.05*y,.7)
    gl,gc,dr,wi=rd('gravel_loop'),rd('gravel_crunch'),rd('dirt_road'),rd('wind');N=lambda s:int(s*SR)
    def nl(x,s,n,xf=.35):return loop(x[N(s):],N(n),N(xf))
    d2=nl(dr,2.55,1.5,.25);d2=np.tile(d2,3)[:N(4.5)];wr('gravel',rms(filt(nl(gl,4,4.5),hp(120)))+.55*rms(filt(d2,hp(45))),.8)
    g2=nl(gc,3.4,3.0,.4);wr('slide',np.tanh(.45*rms(.75*rms(filt(g2,hp(500)))+.6*rms(filt(np.tile(d2,1)[:N(3)],hp(220)))+.35*rms(filt(nl(gl,11,3.0),hp(900))))),.8)
    wr('wind',rms(filt(nl(wi,3,6.0,.8),hp(60))),.75)
    je,af=rd('jet'),rd('afterburner');jl=nl(je,2,3.2,.5);al=nl(af,24.5,3.2,.5);t=np.arange(N(3.2))/SR;sub=np.sin(2*np.pi*round(47*3.2)/3.2*t)
    wr('boost',np.tanh((.85*rms(filt(jl,hp(40)))+.75*rms(filt(al,hp(900)))+.35*sub)*.6),.86)
    def shot(x,L,pre=.008,th=.04):
        i=max(0,np.argmax(np.abs(x)>th*np.abs(x).max())-N(pre));y=x[i:i+N(L)].copy();k=min(len(y),N(.12));y[-k:]*=np.linspace(1,0,k)**2;return y
    def mix(*a):
        n=max(len(x) for x,_ in a);o=np.zeros(n)
        for x,g in a:o[:len(x)]+=g*x/np.abs(x).max()
        return o
    wr('ignite',mix((shot(rd('ignite1'),1.5),1),(shot(rd('ignite2'),1.0),.8)),.92);wr('splash',shot(rd('splash1'),1.3),.8);wr('splash2',shot(rd('splash2'),1.0),.8)
    wr('thud',mix((shot(rd('ground'),.9),1),(shot(rd('impact'),.5),.8)),.92);wr('clank',shot(filt(rd('collision'),hp(180)),.7),.8);wr('crash',shot(rd('crash'),1.05),.9)
    rb=rd('race_beeps');e=np.abs(rb);on=np.where(e>.08)[0];st=[on[0]]+[b for a,b in zip(on[:-1],on[1:]) if b-a>N(.15)];print('beeps at',[round(s/SR,2) for s in st]);wr('beep',shot(rb[st[0]:st[0]+N(.62)],.6),.6);wr('go',shot(rb[st[3]:],.95),.6);wr('click',shot(rd('click'),.3),.6)
if __name__=='__main__':main()
