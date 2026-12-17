// Offline contact bake for Rooted Silence. BVH and intersection kernel
// adapted from the nearby Forest Fold House contact.cpp. Build with Clang.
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
constexpr float reach=.57f;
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
struct Point {
  float x,y,z;
  V vector() const { return {x,y,z}; }
};
struct Sample { Point p,n; };
struct Face { Point a,b,c; };
constexpr int S = 192;
array<V,S> rays;

unsigned char visibility(const Sample& s) {
  V n=unit(s.n.vector()),p=s.p.vector()+n*.001f;
  V tangent=unit(cross(n,fabsf(n.y)>.9f?V{1,0,0}:V{0,1,0}));
  V bitangent=cross(n,tangent);
  float occlusion=0;
  for (V ray : rays) {
    float distance=trace(p,tangent*ray.x+bitangent*ray.y+n*ray.z);
    float weight=1-distance/reach;
    occlusion+=weight*(.4f+.6f*weight);
  }
  // Diffuse-only modulation: let over a third of ambient light through even
  // in the deepest recesses. Leave unoccluded limestone untouched.
  return lroundf(255.f*(1-.65f*occlusion/S));
}

int main() {
  unsigned int count;
  if (fread(&count,sizeof count,1,stdin)!=1 || !count || count>1000000) return 1;
  vector<Sample> samples(count);
  if (fread(samples.data(),sizeof(Sample),count,stdin)!=count) return 2;
  Face face;
  while (fread(&face,sizeof face,1,stdin)==1) {
    V p=face.a.vector(), e=face.b.vector()-p, f=face.c.vector()-p;
    if (dot(cross(e,f),cross(e,f))>1e-18f) tris.push_back({p,e,f,p+(e+f)/3.f});
  }
  if (tris.empty()) return 3;
  build(0,tris.size());
  // Cosine-weighted Fibonacci hemisphere. A common pattern keeps duplicate
  // UV seam vertices with equal normals shaded identically.
  for (int i=0;i<S;i++) {
    float q=(i+.5f)/S,a=i*2.39996323f;
    rays[i]={sqrtf(q)*cosf(a),sqrtf(q)*sinf(a),sqrtf(1-q)};
  }
  vector<unsigned char> colors(count);
  atomic<unsigned> next=0;
  vector<thread> workers;
  for (int i=0;i<3;i++) workers.emplace_back([&]{
    for (unsigned v=next++;v<count;v=next++) colors[v]=visibility(samples[v]);
  });
  for (auto& worker:workers) worker.join();
  fprintf(stderr,"%zu triangles, %u vertices x %d rays\n",tris.size(),count,S);
  return fwrite(colors.data(),1,count,stdout)==count ? 0 : 4;
}
