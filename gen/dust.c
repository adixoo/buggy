// Ray-marched dust puffs: R = lit from the right, G = lit from above, B = opacity. 4x2 atlas
#include <stdio.h>
#include <math.h>
#include <stdlib.h>
#define S 256
static float rt[64][64][64];
static float n3(float x,float y,float z){int a=floorf(x),b=floorf(y),c=floorf(z);x-=a;y-=b;z-=c;x=x*x*(3-2*x);y=y*y*(3-2*y);z=z*z*(3-2*z);
#define R(i,j,k) rt[(a+i)&63][(b+j)&63][(c+k)&63]
 float p=(R(0,0,0)*(1-x)+R(1,0,0)*x)*(1-y)+(R(0,1,0)*(1-x)+R(1,1,0)*x)*y,q=(R(0,0,1)*(1-x)+R(1,0,1)*x)*(1-y)+(R(0,1,1)*(1-x)+R(1,1,1)*x)*y;return p*(1-z)+q*z;}
static float dens(float x,float y,float z,float o){float r=sqrtf(x*x+y*y+z*z);if(r>1.05f)return 0;float f=0,a=.5,q=2.1;for(int i=0;i<5;i++){f+=a*fabsf(n3(x*q+o,y*q+o*2,z*q+o*3)*2-1);a*=.52f;q*=2.07f;}
 float d=(1-r)*1.25f-f*.95f+.02f;d=d<0?0:d;return d*5.5f*(r>.8f?(1.05f-r)/.25f:1);}
int main(){srand(4);for(int i=0;i<64*64*64;i++)rt[0][0][i]=rand()/(float)RAND_MAX;unsigned char*o=malloc(S*4*S*2*3);
 for(int t=0;t<8;t++){int tx=(t%4)*S,ty=(t/4)*S;float of=t*7.3f+1;for(int j=0;j<S;j++)for(int i=0;i<S;i++){float x=(i+.5f)/S*2.1f-1.05f,y=1.05f-(j+.5f)/S*2.1f;float T=1,a=0,b=0;
  for(float z=1;z>-1;z-=.045f){float d=dens(x,y,z,of);if(d<=0)continue;float s=expf(-d*.045f*2.6f);float l1=0,l2=0;for(int k=1;k<9;k++){float u=k*.085f;l1+=dens(x+u,y+u*.15f,z+u*.2f,of);l2+=dens(x,y+u,z+u*.15f,of);}
   a+=T*(1-s)*(.2f+.8f*expf(-l1*.085f*1.5f));b+=T*(1-s)*(.2f+.8f*expf(-l2*.085f*1.5f));T*=s;}
  float al=1-T;unsigned char*p=o+((ty+j)*S*4+tx+i)*3;p[0]=al>0?255*fminf(1,a/al):128;p[1]=al>0?255*fminf(1,b/al):128;p[2]=255*al;}}
 FILE*f=fopen("gen/dust.raw","wb");fwrite(o,1,S*S*24,f);fclose(f);}
