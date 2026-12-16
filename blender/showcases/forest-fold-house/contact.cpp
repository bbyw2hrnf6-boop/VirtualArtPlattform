// Offline, metre-scale contact visibility on the exported Blender UV charts.
// clang++ -O3 -std=c++17 contact.cpp -o contact
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <thread>
#include <vector>
using namespace std;
using V=float __attribute__((ext_vector_type(3)));
V lo(V a,V b){return __builtin_elementwise_min(a,b);}
V hi(V a,V b){return __builtin_elementwise_max(a,b);}
float dot(V a,V b){V v=a*b;return v.x+v.y+v.z;}
V cross(V a,V b){return a.yzx*b.zxy-a.zxy*b.yzx;}
V unit(V a){return a/sqrtf(dot(a,a));}
struct Vertex{float x,y,z,u,v;V p()const{return V{x,y,z};}};
struct Face{int group;Vertex a,b,c;};
struct Tri{V p,e,f,center;};
struct Node{V min,max;int start,end,left,right;};
vector<Tri> tris;
vector<Node> nodes;
int build(int start,int end){
  int id=nodes.size();
  nodes.push_back({});
  V l=1e6f,h=-1e6f;
  for(int i=start;i<end;i++){
    auto &t=tris[i];l=lo(l,t.p+lo(V{},lo(t.e,t.f)));h=hi(h,t.p+hi(V{},hi(t.e,t.f)));
  }
  nodes[id]={l-.00001f,h+.00001f,start,end,-1,-1};
  if(end-start>6){
    V s=h-l;
    int a=s.x>s.y?0:1;if(s.z>s[a])a=2;
    int mid=(start+end)/2;
    nth_element(tris.begin()+start,tris.begin()+mid,tris.begin()+end,[a](const Tri& x,const Tri& y){return x.center[a]<y.center[a];});
    nodes[id].left=build(start,mid);nodes[id].right=build(mid,end);
  }
  return id;
}
constexpr float reach=.32f;
float trace(V p,V d){
  V inv=1.f/d;
  int stack[64]={0},n=1;
  float hit=reach;
  while(n){
    auto &b=nodes[stack[--n]];
    V a=(b.min-p)*inv,c=(b.max-p)*inv,l=lo(a,c),h=hi(a,c);
    if(max(max(l.x,l.y),max(l.z,0.f))>min(min(h.x,h.y),min(h.z,hit)))continue;
    if(b.left>=0){stack[n++]=b.left;stack[n++]=b.right;continue;}
    for(int i=b.start;i<b.end;i++){
      auto &t=tris[i];V q=cross(d,t.f);float det=dot(t.e,q);
      if(fabsf(det)<1e-10f)continue;
      V w=p-t.p;float u=dot(w,q)/det;if(u<0||u>1)continue;
      V r=cross(w,t.e);float v=dot(r,d)/det;if(v<0||u+v>1)continue;
      float z=dot(r,t.f)/det;if(z>.0005f&&z<hit)hit=z;
    }
  }
  return hit;
}
constexpr int N=768,S=48;
struct Sample{V point,normal;};
array<V,S> rays;
float visibility(const Sample& s,int pixel){
  V n=s.normal,t=unit(cross(n,fabsf(n.y)>.9f?V{1,0,0}:V{0,1,0})),b=cross(n,t);
  float angle=float((unsigned(pixel)*2654435761u)>>16)*.0000958738f;
  V x=t*cosf(angle)+b*sinf(angle),y=cross(n,x);
  float sum=0;
  for(auto r:rays){
    float distance=trace(s.point+n*.0015f,x*r.x+y*r.y+n*r.z);
    float weight=1-distance/reach;sum+=weight*weight;
  }
  return 1-.36f*sum/S;
}
int main(){
  vector<Face> faces;Face f;
  while(fread(&f,sizeof f,1,stdin)==1){
    V p=f.a.p(),e=f.b.p()-p,h=f.c.p()-p;
    if(dot(cross(e,h),cross(e,h))<1e-18f)continue;
    faces.push_back(f);tris.push_back({p,e,h,p+(e+h)/3.f});
  }
  if(tris.empty())return 1;
  build(0,tris.size());
  for(int i=0;i<S;i++){
    float q=(i+.5f)/S,a=i*2.39996323f;
    rays[i]={sqrtf(q)*cosf(a),sqrtf(q)*sinf(a),sqrtf(1-q)};
  }
  vector<unsigned char> atlas(N*N*20,255);
  for(int g=0;g<20;g++){
    vector<Sample> samples(N*N);
    for(auto &face:faces)if(face.group==g){
      auto a=face.a,b=face.b,c=face.c;
      float u=b.u-a.u,v=b.v-a.v,w=c.u-a.u,h=c.v-a.v,det=u*h-v*w;
      if(fabsf(det)<1e-14f)continue;
      V e=b.p()-a.p(),f=c.p()-a.p(),n=unit(cross(e,f));
      for(int y=max(0,int(min({a.v,b.v,c.v})*N));y<=min(N-1,int(max({a.v,b.v,c.v})*N));y++)
      for(int x=max(0,int(min({a.u,b.u,c.u})*N));x<=min(N-1,int(max({a.u,b.u,c.u})*N));x++){
        float i=(x+.5f)/N-a.u,j=(y+.5f)/N-a.v,r=(i*h-j*w)/det,s=(u*j-v*i)/det;
        if(r>=0&&s>=0&&r+s<=1)samples[y*N+x]={a.p()+r*e+s*f,n};
      }
    }
    vector<float> pixels(N*N);
    atomic<int> row=0;vector<thread> workers;
    for(int k=0;k<6;k++)workers.emplace_back([&]{
      for(int y=row++;y<N;y=row++)for(int i=y*N;i<(y+1)*N;i++)
        if(dot(samples[i].normal,samples[i].normal)>.5f)pixels[i]=visibility(samples[i],i);
    });
    for(auto &t:workers)t.join();
    // Extend chart borders for mip sampling without darkening empty UV space.
    int filled=0;double sum=0;
    for(float a:pixels)if(a){filled++;sum+=a;}
    if(!filled)return 2;
    for(int k=0;k<3;k++){
      auto prev=pixels;
      for(int i=0;i<N*N;i++)if(!prev[i]){
        for(int d:{-1,1,-N,N})if(i+d>=0&&i+d<N*N&&abs((i+d)%N-i%N)<=1&&prev[i+d]){pixels[i]=prev[i+d];break;}
      }
    }
    for(int i=0;i<N*N;i++)if(pixels[i])atlas[(g/5*N+i/N)*5*N+g%5*N+i%N]=lround(pixels[i]*255);
    fprintf(stderr,"group %d: %d samples x %d rays, mean %.5f\n",g,filled,S,sum/filled);
  }
  printf("P5\n%d %d\n255\n",N*5,N*4);
  fwrite(atlas.data(),1,atlas.size(),stdout);
}
