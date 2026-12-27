// Offline world generator: canyon terrain, erosion, race track, baked sun shadow + AO
#include <stdio.h>
#include <stdlib.h>
#include <math.h>
#include <string.h>
#define N 1024
#define CELL 1.5f
#define FN 512
#define FCELL 24.f
#define M 2048
static float H[N*N],T[N*N],F[FN*FN],SED[N*N],D[N*N],HARD[N*N];
static float cl(float x,float a,float b){return x<a?a:x>b?b:x;}
static float ss(float a,float b,float x){float t=cl((x-a)/(b-a),0,1);return t*t*(3-2*t);}
static float mixf(float a,float b,float t){return a+(b-a)*t;}
static unsigned hsh(int x,int y,int s){unsigned h=x*374761393u+y*668265263u+s*2246822519u;h=(h^(h>>13))*1274126177u;return h^(h>>16);}
static float g2(int ix,int iy,float dx,float dy,int s){float a=hsh(ix,iy,s)*(6.2831853f/4294967296.f);return cosf(a)*dx+sinf(a)*dy;}
static float pn(float x,float y,int s){int ix=floorf(x),iy=floorf(y);float fx=x-ix,fy=y-iy;
 float u=fx*fx*fx*(fx*(fx*6-15)+10),v=fy*fy*fy*(fy*(fy*6-15)+10);
 return 1.5f*mixf(mixf(g2(ix,iy,fx,fy,s),g2(ix+1,iy,fx-1,fy,s),u),mixf(g2(ix,iy+1,fx,fy-1,s),g2(ix+1,iy+1,fx-1,fy-1,s),u),v);}
static float fbm(float x,float y,int o,int s){float a=.5,r=0;for(int i=0;i<o;i++){r+=a*pn(x,y,s+i);x=x*2.03f+13.7f;y=y*2.03f-7.1f;a*=.5f;}return r;}
static float ridge(float x,float y,int o,int s){float a=.5,r=0;for(int i=0;i<o;i++){float n=1-fabsf(pn(x,y,s+i));r+=a*n*n;x=x*2.1f+3.7f;y=y*2.1f+9.1f;a*=.5f;}return r;}
// terraced mesa profile, m in 0..1 -> 0..1 with cliffs and benches
static float mesa(float m){float c1=ss(.30f,.36f,m),c2=ss(.52f,.565f,m),c3=ss(.74f,.77f,m);
 return .10f*ss(.05f,.30f,m)+.30f*c1+.06f*ss(.36f,.52f,m)+.30f*c2+.05f*ss(.565f,.74f,m)+.17f*c3+.02f*ss(.77f,1,m);}
static float base(float x,float z,float open){ // open: 0 = keep valley, 1 = mesas allowed
 float wx=x+70*fbm(x*.004f,z*.004f,4,11),wz=z+70*fbm(x*.004f+9,z*.004f+4,4,23);
 float m=.5f+1.15f*fbm(wx*.0019f,wz*.0019f,5,101)+.10f*fbm(wx*.014f,wz*.014f,4,131);
 float r=sqrtf(x*x+z*z);
 m+=.16f*ss(560,900,r); m-=.10f*ss(1500,5000,r)*.6f;
 m=cl(m*open - .10f*(1-open),0,1);
 float gully=ridge(wx*.011f,wz*.011f,4,201);
 m=cl(m-.10f*gully*ss(.1f,.5f,m)+.03f,0,1);
 float h=8+22*fbm(x*.0016f,z*.0016f,3,51)+4.5f*fbm(x*.008f,z*.008f,4,61)+.9f*fbm(x*.04f,z*.04f,3,71);
 // wind dunes
 float du=ss(-.05f,.25f,fbm(x*.0024f+5,z*.0024f,2,81));
 float ph=(x*.8f+z*.6f)*.045f+2.2f*fbm(x*.006f,z*.006f,3,91);
 float sd=.5f+.5f*sinf(ph);h+=du*3.2f*powf(sd,1.7f)*(1-ss(.1f,.3f,m));
 return h+mesa(m)*105*(.8f+.4f*fbm(x*.0012f+40,z*.0012f,2,301));}
typedef struct{float x,z,y,bank,k,w,s;}TP; static TP P[4096];static int np;
static float cp[][2]={{-380,420},{-150,455},{90,470},{330,430},{520,270},{480,70},{310,-15},{250,-170},{400,-300},{490,-460},{300,-575},{80,-490},{-30,-320},{-50,-130},{-190,-50},{-300,-190},{-350,-400},{-520,-470},{-610,-260},{-470,-70},{-545,120},{-590,300},{-520,405}};
static int NC=sizeof(cp)/sizeof(cp[0]);
static void cr(float t,float*o){int i=(int)floorf(t);float f=t-i;float*a=cp[(i-1+NC)%NC],*b=cp[i%NC],*c=cp[(i+1)%NC],*d=cp[(i+2)%NC];
 float t0=0,t1=powf(hypotf(b[0]-a[0],b[1]-a[1]),.5),t2=t1+powf(hypotf(c[0]-b[0],c[1]-b[1]),.5),t3=t2+powf(hypotf(d[0]-c[0],d[1]-c[1]),.5);float tt=t1+(t2-t1)*f;
 for(int k=0;k<2;k++){float A1=(t1-tt)/(t1-t0)*a[k]+(tt-t0)/(t1-t0)*b[k],A2=(t2-tt)/(t2-t1)*b[k]+(tt-t1)/(t2-t1)*c[k],A3=(t3-tt)/(t3-t2)*c[k]+(tt-t2)/(t3-t2)*d[k];
 float B1=(t2-tt)/(t2-t0)*A1+(tt-t0)/(t2-t0)*A2,B2=(t3-tt)/(t3-t1)*A2+(tt-t1)/(t3-t1)*A3;o[k]=(t2-tt)/(t2-t1)*B1+(tt-t1)/(t2-t1)*B2;}}
static float samp(float*a,int n,float cell,float x,float z){float fx=cl(x/cell+n*.5f,0,n-1.001f),fz=cl(z/cell+n*.5f,0,n-1.001f);int i=fx,j=fz;fx-=i;fz-=j;
 return mixf(mixf(a[j*n+i],a[j*n+i+1],fx),mixf(a[(j+1)*n+i],a[(j+1)*n+i+1],fx),fz);}
static void smoothP(float*v,int n,int r,int it){float*t=malloc(n*4);while(it--){float s=0;for(int i=-r;i<=r;i++)s+=v[(i+n)%n];for(int i=0;i<n;i++){t[i]=s/(2*r+1);s+=v[(i+r+1)%n]-v[(i-r+n)%n];}memcpy(v,t,n*4);}free(t);}
static float rnd(){return rand()/(RAND_MAX+1.f);}
static void erode(int drops){ // droplet erosion
 for(int q=0;q<drops;q++){float x=rnd()*(N-3)+1,y=rnd()*(N-3)+1,dx=0,dy=0,v=1,w=1,s=0;
  for(int l=0;l<60;l++){int i=x,j=y;float u=x-i,t=y-j;if(i<1||j<1||i>N-3||j>N-3)break;int k=j*N+i;
   float a=H[k],b=H[k+1],c=H[k+N],d=H[k+N+1];float gx=(b-a)*(1-t)+(d-c)*t,gy=(c-a)*(1-u)+(d-b)*u;float h=a*(1-u)*(1-t)+b*u*(1-t)+c*(1-u)*t+d*u*t;
   dx=dx*.1f-gx*.9f;dy=dy*.1f-gy*.9f;float L=hypotf(dx,dy);if(L<1e-6f)break;dx/=L;dy/=L;float nx=x+dx,ny=y+dy;int ii=nx,jj=ny;if(ii<1||jj<1||ii>N-3||jj>N-3)break;float uu=nx-ii,tt=ny-jj;int kk=jj*N+ii;
   float nh=H[kk]*(1-uu)*(1-tt)+H[kk+1]*uu*(1-tt)+H[kk+N]*(1-uu)*tt+H[kk+N+1]*uu*tt;float dh=nh-h;
   float cap=fmaxf(-dh,.01f)*v*w*3.2f;float amt;
   if(s>cap||dh>0){amt=dh>0?fminf(dh,s):(s-cap)*.3f;s-=amt;H[k]+=amt*(1-u)*(1-t);H[k+1]+=amt*u*(1-t);H[k+N]+=amt*(1-u)*t;H[k+N+1]+=amt*u*t;SED[k]+=amt;}
   else{amt=fminf((cap-s)*.28f*HARD[k],-dh);for(int a2=-1;a2<=1;a2++)for(int b2=-1;b2<=1;b2++){float wt=(a2||b2)?((a2&&b2)?.0625f:.125f):.25f;H[k+a2*N+b2]-=amt*wt;}s+=amt;}
   v=sqrtf(fmaxf(v*v-dh*4,.05f));w*=.98f;x=nx;y=ny;}}}
static void thermal(int it,float tal){while(it--){for(int j=1;j<N-1;j++)for(int i=1;i<N-1;i++){int k=j*N+i;int o[4]={1,-1,N,-N};for(int q=0;q<4;q++){float d=H[k]-H[k+o[q]];float t=tal*(1+2.2f*(1-HARD[k]));if(d>t){float m=(d-t)*.18f;H[k]-=m;H[k+o[q]]+=m;}}}}}
static float jump(float s,float s0,float up,float top,float dn,float h){float d=s-s0;if(d<0||d>up+top+dn)return 0;if(d<up){float t=d/up;return h*t*t*(1.6f-.6f*t);}if(d<up+top)return h*(1-.0f*(d-up));float t=(d-up-top)/dn;return h*(1-ss(0,1,t));}
static void bake(float*h,int n,float cell,unsigned char*o,int m,float mc,const float*sun){
 float sl=hypotf(sun[0],sun[2]),sx=sun[0]/sl,sz=sun[2]/sl,te=sun[1]/sl;
 for(int j=0;j<m;j++)for(int i=0;i<m;i++){float x=(i-m*.5f+.0f)*mc,z=(j-m*.5f)*mc;float y=samp(h,n,cell,x,z)+.15f;float mn=1;
  for(float d=mc*1.5f,st=mc;d<n*cell*.7f;d+=st,st*=1.012f){float hy=samp(h,n,cell,x+sx*d,z+sz*d);float a=(y+te*d-hy)/d;mn=fminf(mn,a);if(mn<-.03f||y+te*d>175)break;}
  float sh=ss(-.022f,.03f,mn);
  float ao=0;for(int q=0;q<12;q++){float an=q*.5235988f+.2f,c=cosf(an),s=sinf(an),t=0;for(float d=mc*1.6f;d<cell*130;d*=1.55f){float hy=samp(h,n,cell,x+c*d,z+s*d);t=fmaxf(t,(hy-y)/d*(1-d/(cell*150)));}ao+=1-t/sqrtf(1+t*t);}
  o[(j*m+i)*3]=sh*255;o[(j*m+i)*3+1]=cl(ao/12,0,1)*255;}}
int main(int c,char**v){
 float sun[3]={atof(v[1]),atof(v[2]),atof(v[3])};srand(7);
 for(int j=0;j<FN;j++)for(int i=0;i<FN;i++)F[j*FN+i]=base((i-FN/2)*FCELL,(j-FN/2)*FCELL,1);
 // spline
 float prev[2],o[2];cr(0,prev);float acc=0;int n=0;float len=0;for(int i=1;i<=NC*400;i++){cr(i/400.f,o);len+=hypotf(o[0]-prev[0],o[1]-prev[1]);prev[0]=o[0];prev[1]=o[1];}
 np=(int)(len/2);float stp=len/np;cr(0,prev);P[0].x=prev[0];P[0].z=prev[1];n=1;for(int i=1;i<=NC*400&&n<np;i++){cr(i/400.f,o);float d=hypotf(o[0]-prev[0],o[1]-prev[1]);acc+=d;if(acc>=stp){acc-=stp;P[n].x=o[0]-(o[0]-prev[0])*acc/d;P[n].z=o[1]-(o[1]-prev[1])*acc/d;n++;}prev[0]=o[0];prev[1]=o[1];}
 np=n;fprintf(stderr,"track %f m, %d pts\n",len,np);
 float *k=malloc(np*4),*y=malloc(np*4);
 for(int i=0;i<np;i++){TP*a=P+(i-3+np)%np,*b=P+i,*d=P+(i+3)%np;float ax=b->x-a->x,az=b->z-a->z,bx=d->x-b->x,bz=d->z-b->z;k[i]=(ax*bz-az*bx)/(hypotf(ax,az)*hypotf(bx,bz))/(3*stp);P[i].s=i*stp;}
 smoothP(k,np,5,3);
 for(int i=0;i<np;i++){float m=0;for(int a=-3;a<=3;a++)m+=base(P[i].x+a*8,P[i].z,.0f);y[i]=m/7;}
 smoothP(y,np,22,4);
 for(int i=0;i<np;i++)y[i]+=6.5f*fbm(P[i].s*.0052f,3.3f,2,777)*2;smoothP(y,np,10,2);
 // features on straights (metres along the lap)
 for(int i=0;i<np;i++){float s=P[i].s;
  y[i]+=jump(s,250,15,9,20,1.9f);            // tabletop after the start straight
  y[i]+=jump(s,1680,16,11,22,2.2f)+jump(s,4170,15,9,22,1.9f);
  y[i]+=jump(s,3120,15,8,20,1.8f)+jump(s,3185,15,8,20,1.8f);
  if(s>2360&&s<2455)y[i]+=.33f*(1-cosf((s-2360)*2*M_PI/10.55f))*.5f*2*ss(2360,2375,s)*(1-ss(2440,2455,s)); // whoops
  y[i]+=3.6f*expf(-powf((s-1050)/26,2))+3.2f*expf(-powf((s-3720)/24,2));}
 smoothP(y,np,1,1);
 for(int i=0;i<np;i++){P[i].y=y[i];P[i].k=k[i];P[i].bank=cl(-k[i]*7.5f,-.16f,.16f);P[i].w=6.3f+1.3f*fbm(P[i].s*.01f,1,2,888)*2;if(P[i].s<150||P[i].s>len-70)P[i].w=8.2f;}
 // distance to track field
 for(int i=0;i<N*N;i++)D[i]=1e9;
 int R=(int)(160/CELL);for(int q=0;q<np;q+=3){int ci=P[q].x/CELL+N/2,cj=P[q].z/CELL+N/2;for(int j=cj-R;j<=cj+R;j++)for(int i=ci-R;i<=ci+R;i++)if(i>=0&&j>=0&&i<N&&j<N){float d=hypotf((i-N/2)*CELL-P[q].x,(j-N/2)*CELL-P[q].z);if(d<D[j*N+i])D[j*N+i]=d;}}
 for(int j=0;j<N;j++)for(int i=0;i<N;i++){float x=(i-N/2)*CELL,z=(j-N/2)*CELL,d=D[j*N+i];if(d>1e8)d=200;
  float near=17+48*ss(-.25f,.3f,fbm(x*.0045f+3,z*.0045f,2,401));float open=ss(near,near+42,d);
  float h=base(x,z,open*(.92f)+ .0f);
  float e=fmaxf(fabsf(x),fabsf(z));float bl=ss(690,760,e);H[j*N+i]=mixf(h,samp(F,FN,FCELL,x,z),bl);
  HARD[j*N+i]=cl(.45f+.9f*fbm(x*.02f,h*.12f,3,501),.12f,1);}
 erode(650000);thermal(12,1.9f);
 // carve the track
 static float best[N*N],lat[N*N],ty[N*N],tw[N*N],tb[N*N];for(int i=0;i<N*N;i++)best[i]=1e9;
 R=(int)(62/CELL);for(int q=0;q<np;q++){TP*a=P+q,*b=P+(q+1)%np;float ex=b->x-a->x,ez=b->z-a->z,L=hypotf(ex,ez);int ci=a->x/CELL+N/2,cj=a->z/CELL+N/2;
  for(int j=cj-R;j<=cj+R;j++)for(int i=ci-R;i<=ci+R;i++){if(i<0||j<0||i>=N||j>=N)continue;float px=(i-N/2)*CELL-a->x,pz=(j-N/2)*CELL-a->z;float t=cl((px*ex+pz*ez)/(L*L),0,1);float qx=px-ex*t,qz=pz-ez*t;float d=hypotf(qx,qz);int k2=j*N+i;if(d<best[k2]){best[k2]=d;lat[k2]=(ex*pz-ez*px)/L;ty[k2]=mixf(a->y,b->y,t);tw[k2]=a->w;tb[k2]=mixf(a->bank,b->bank,t);}}}
 for(int i=0;i<N*N;i++)if(best[i]<62){float d=best[i],w=tw[i];float y0=ty[i]+tb[i]*cl(lat[i],-w-2,w+2);
  float berm=.55f*expf(-powf((d-w-1.8f)/1.3f,2));y0+=berm*(1+3*fabsf(tb[i])*(lat[i]*tb[i]>0));
  float dh=H[i]-y0;float reach=w+2.5f+cl(fabsf(dh)*1.25f,5,46);float t=ss(w+1.5f,reach,d);H[i]=mixf(y0,H[i],t);SED[i]*=t;}
 // smooth only just outside the track
 for(int it=0;it<2;it++){memcpy(T,H,sizeof H);for(int j=1;j<N-1;j++)for(int i=1;i<N-1;i++){int q=j*N+i;if(best[q]>tw[q]+1&&best[q]<tw[q]+16&&best[q]<60){H[q]=(T[q]*4+T[q-1]+T[q+1]+T[q-N]+T[q+N])/8;}}}
 float mn=1e9,mx=-1e9;for(int i=0;i<N*N;i++){mn=fminf(mn,H[i]);mx=fmaxf(mx,H[i]);}fprintf(stderr,"h %f..%f\n",mn,mx);
 FILE*f=fopen("gen/h.raw","wb");fwrite(H,4,N*N,f);fclose(f);f=fopen("gen/sed.raw","wb");fwrite(SED,4,N*N,f);fclose(f);
 for(int j=0;j<FN;j++)for(int i=0;i<FN;i++){}f=fopen("gen/far.raw","wb");fwrite(F,4,FN*FN,f);fclose(f);
 unsigned char*b=calloc(M*M,3);bake(H,N,CELL,b,M,CELL*N/M,sun);f=fopen("gen/maps.raw","wb");fwrite(b,1,M*M*3,f);fclose(f);
 // far map: insert the near heights so shadows agree
 for(int j=0;j<FN;j++)for(int i=0;i<FN;i++){float x=(i-FN/2)*FCELL,z=(j-FN/2)*FCELL;if(fabsf(x)<740&&fabsf(z)<740)F[j*FN+i]=samp(H,N,CELL,x,z);}
 b=calloc(FN*FN,3);bake(F,FN,FCELL,b,FN,FCELL,sun);f=fopen("gen/fmaps.raw","wb");fwrite(b,1,FN*FN*3,f);fclose(f);
 f=fopen("gen/track.json","w");fprintf(f,"{\"len\":%.2f,\"step\":%.5f,\"p\":[",len,stp);for(int i=0;i<np;i++)fprintf(f,"%s%.2f,%.2f,%.2f,%.4f,%.5f,%.2f",i?",":"",P[i].x,P[i].z,P[i].y,P[i].bank,P[i].k,P[i].w);fprintf(f,"]}");fclose(f);}
