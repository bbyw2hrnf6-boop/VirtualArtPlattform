// Threshold | CPU renderer and static illumination baker. Metres, Three.js axes.
// See README.md for baking and rendering from the original project GLB.
// All authored surfaces use the same material evaluation in both passes.
// BVH traversal adapted from the Forest Fold House visibility baker.
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <thread>
#include <vector>
using namespace std;
using V = float __attribute__((ext_vector_type(3)));
V lo(V a, V b) { return __builtin_elementwise_min(a, b); }
V hi(V a, V b) { return __builtin_elementwise_max(a, b); }
float dot(V a, V b) {
  V v = a * b;
  return v.x + v.y + v.z;
}
V cross(V a, V b) { return a.yzx * b.zxy - a.zxy * b.yzx; }
float len(V a) { return sqrtf(dot(a, a)); }
V unit(V a) { return a / max(.000001f, len(a)); }
float sat(float v) { return min(1.f, max(0.f, v)); }
float sq(float v) { return v * v; }
float frac(float v) { return v - floorf(v); }
thread_local unsigned seed;
float rng() {
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return (seed >> 8) / 16777216.f;
}
V disk(V n, float r) {
  V a = unit(cross(n, fabsf(n.y) > .9f ? V{1, 0, 0} : V{0, 1, 0})), b = cross(n, a);
  float q = rng() * 6.2831853f;
  return (a * cosf(q) + b * sinf(q)) * sqrtf(rng()) * r;
}
struct Vertex {
  float x, y, z, nx, ny, nz, u, v;
  V p() const { return V{x, y, z}; }
  V n() const { return V{nx, ny, nz}; }
};
struct Tri {
  V p, e, f, center;
  int a, b, c, m;
};
struct Node {
  V min, max;
  int start, end, left, right;
};
vector<Vertex> vertices;
vector<int> materials;
vector<Tri> tris;
vector<Node> nodes;
int build(int start, int end) {
  int id = nodes.size();
  nodes.push_back({});
  V l = 1e6f, h = -1e6f, lc = 1e6f, hc = -1e6f;
  for (int i = start; i < end; i++) {
    auto &t = tris[i];
    l = lo(l, t.p + lo(V{}, lo(t.e, t.f)));
    h = hi(h, t.p + hi(V{}, hi(t.e, t.f)));
    lc = lo(lc, t.center);
    hc = hi(hc, t.center);
  }
  nodes[id] = {l - .00001f, h + .00001f, start, end, -1, -1};
  if (end - start > 6) {
    V s = hc - lc;
    int a = s.x > s.y ? 0 : 1;
    if (s.z > s[a])
      a = 2;
    int mid = (start + end) / 2;
    nth_element(tris.begin() + start, tris.begin() + mid, tris.begin() + end,
                [a](const Tri &x, const Tri &y) { return x.center[a] < y.center[a]; });
    nodes[id].left = build(start, mid);
    nodes[id].right = build(mid, end);
  }
  return id;
}
struct Hit {
  int id = -1;
  float t = 100, u = 0, v = 0;
};
Hit trace(V p, V d, float reach = 100) {
  V inv = 1.f / d;
  int stack[64] = {0}, n = 1;
  Hit hit;
  hit.t = reach;
  while (n) {
    auto &b = nodes[stack[--n]];
    V a = (b.min - p) * inv, c = (b.max - p) * inv, l = lo(a, c), h = hi(a, c);
    if (max(max(l.x, l.y), max(l.z, 0.f)) > min(min(h.x, h.y), min(h.z, hit.t)))
      continue;
    if (b.left >= 0) {
      stack[n++] = b.left;
      stack[n++] = b.right;
      continue;
    }
    for (int i = b.start; i < b.end; i++) {
      auto &t = tris[i];
      V q = cross(d, t.f);
      float det = dot(t.e, q);
      if (fabsf(det) < 1e-10f)
        continue;
      V w = p - t.p;
      float u = dot(w, q) / det;
      if (u < 0 || u > 1)
        continue;
      V r = cross(w, t.e);
      float v = dot(r, d) / det;
      if (v < 0 || u + v > 1)
        continue;
      float z = dot(r, t.f) / det;
      if (z > .0002f && z < hit.t)
        hit = {i, z, u, v};
    }
  }
  return hit;
}
struct Texture {
  int w = 0, h = 0;
  vector<unsigned char> data;
  V at(int x, int y) const {
    auto t = data.data() + 3 * ((y & (h - 1)) * w + (x & (w - 1)));
    return V{float(t[0]), float(t[1]), float(t[2])} / 255.f;
  }
  V read(float u, float v) const {
    float a = frac(u) * w - .5f, b = frac(v) * h - .5f;
    int x = floorf(a), y = floorf(b);
    // Artist files have non-power-of-two aspect ratios and dimensions.
    if ((w & (w - 1)) || (h & (h - 1))) {
      auto px = [&](int i, int j) {
        auto t = data.data() + 3 * (clamp(j, 0, h - 1) * w + clamp(i, 0, w - 1));
        return V{float(t[0]), float(t[1]), float(t[2])} / 255.f;
      };
      return (px(x, y) * (1 - frac(a)) + px(x + 1, y) * frac(a)) * (1 - frac(b)) +
             (px(x, y + 1) * (1 - frac(a)) + px(x + 1, y + 1) * frac(a)) * frac(b);
    }
    return (at(x, y) * (1 - frac(a)) + at(x + 1, y) * frac(a)) * (1 - frac(b)) +
           (at(x, y + 1) * (1 - frac(a)) + at(x + 1, y + 1) * frac(a)) * frac(b);
  }
} tex[41];
struct Light {
  V p, d;
};
vector<Light> lights;
void load() {
  FILE *fp = fopen("scene.bin", "rb");
  if (!fp) {
    perror("scene.bin");
    exit(1);
  }
  int m, n, k;
  while (fread(&m, 4, 1, fp)) {
    if (fread(&n, 4, 1, fp) != 1 || fread(&k, 4, 1, fp) != 1)
      exit(2);
    int base = vertices.size();
    vertices.resize(base + n);
    materials.insert(materials.end(), n, m);
    if (fread(vertices.data() + base, sizeof(Vertex), n, fp) != size_t(n))
      exit(3);
    for (int i = 0; i < k; i += 3) {
      int a[3];
      if (fread(a, 4, 3, fp) != 3)
        exit(4);
      for (int &j : a)
        j += base;
      V p = vertices[a[0]].p(), e = vertices[a[1]].p() - p, f = vertices[a[2]].p() - p;
      if (dot(cross(e, f), cross(e, f)) > 1e-18f)
        tris.push_back({p, e, f, p + (e + f) / 3.f, a[0], a[1], a[2], m});
    }
  }
  fclose(fp);
  build(0, tris.size());
  for (int i = 0; i <= 40; i++) {
    FILE *f = fopen(("tex" + to_string(i) + ".bin").c_str(), "rb");
    if (!f)
      continue;
    auto &t = tex[i];
    fread(&t.w, 4, 1, f);
    fread(&t.h, 4, 1, f);
    t.data.resize(3 * t.w * t.h);
    if (fread(t.data.data(), 1, t.data.size(), f) != t.data.size())
      exit(5);
    fclose(f);
  }
  for (int i : {5, 9, 15, 16, 24, 25, 26, 27, 28, 29, 30}) {
    if (tex[i].data.empty()) {
      fprintf(stderr, "Missing texture %d\n", i);
      exit(6);
    }
  }
  fp = fopen("sources.bin", "rb");
  if (!fp) {
    perror("sources.bin");
    exit(7);
  }
  float l[6];
  while (fread(l, 4, 6, fp) == 6)
    lights.push_back({{l[0], l[1], l[2]}, {l[3], l[4], l[5]}});
  fclose(fp);
}
V ray(V p, V d, int depth);
float smooth(float l, float h, float a) {
  float x = sat((a - l) / (h - l));
  return x * x * (3 - 2 * x);
}
float sunSlit(V p) {
  float k = p.z - .34f * p.x + .47f * p.y + 1.41f;
  return (smooth(.35f, .078f, fabsf(k)) + .28f * smooth(.153f, .01f, fabsf(k - .53f))) *
         smooth(.75f, 5.8f, p.x);
}
V shade(V p, V n, V eye, int m, float u, float v, int depth) {
  if (m >= 24 && m <= 30) {
    V art = tex[m].read(u, v);
    return art * art;
  }
  float x = fabsf(p.x), z = fabsf(p.z), y = p.y;
  bool stone = m == 5 || m == 6, leaf = m == 31 || m == 34 || m == 33 || m == 32;
  if (m == 39)
    return {4.5f, 2.4f, 1.05f};
  if (m == 40)
    return {3.8f, 2.4f, 1.3f};
  if (m == 2) {
    if (y < .33f)
      return {.079f, .043f, .018f};
    if (y > 4.7f && z < 6.f && x < 6.f)
      return {.97f, .61f, .32f};
    return V{.016f, .013f, .011f} * (1.f + .42f * y);
  }
  if (m == 3)
    return V{.006f, .005f, .004f};
  V base = {.13f, .106f, .087f};
  V refl = 2 * dot(n, eye) * n - eye;
  float angle = sat(dot(n, eye)), edge = sq(sq(1 - angle));
  float gloss = 0, rough = .05f, metal = 0;
  float k = x > 6 ? p.z : p.x;
  switch (m) {
  case 0:
  case 36:
  case 23: {
    base = {.37f, .204f, .085f};
    metal = 1;
    gloss = .42f;
    rough = .105f;
    break;
  }
  case 1:
  case 4:
  case 15: {
    float a = tex[15].read(k * .32f, (m == 1 ? p.z : y) * .32f).x;
    float b = tex[15].read(k * 2.15f, (m == 1 ? p.z : y) * 2.15f).x;
    base = V{.105f, .088f, .075f} * (1.02f + (a - .26f) * 3.65f + (b - .26f) * 2.5f);
    if (m == 4)
      base *= .84f;
    if (m == 1)
      base *= .47f;
    break;
  }
  case 5:
  case 6: {
    V a = tex[5].read(p.x * .186f + .03f, p.z * .186f);
    float vein = max(0.f, a.x - .112f);
    base = V{.023f, .021f, .020f} + V{.81f, .74f, .64f} * (vein * vein * .83f + vein * .36f);
    base *= m == 5 ? 1.f : .933f;
    gloss = .10f + .61f * edge;
    rough = .0048f + vein * .026f;
    break;
  }
  case 9: {
    float grain = tex[9].read((p.x + p.z * .05f) * 1.2f, (p.z + y) * 1.2f).x;
    base = V{.053f, .033f, .025f} * max(.35f, .97f + (grain - .15f) * 4.5f);
    gloss = .042f + edge * .128f;
    rough = .14f;
    break;
  }
  case 10:
    base = {.18f, .109f, .06f};
    break;
  case 11:
  case 13:
  case 38: {
    base = V{.016f, .014f, .013f} * (m == 11 ? 1.7f : 1.f);
    gloss = m == 11 ? .083f : .022f;
    rough = .125f;
    break;
  }
  case 16:
  case 37: {
    V wood = tex[16].read(y * .34f, k * .7f + p.z * .16f);
    base = wood * wood * V{.63f, .60f, .62f};
    gloss = .026f;
    rough = .17f;
    break;
  }
  case 31:
  case 32:
  case 33:
  case 34: {
    float ribs = .90f + .07f * sinf(332 * v - 52 * fabsf(u - .5f) + sin(11 * v)) +
                 .05f * sinf(126 * v - 17 * fabsf(u - .5f));
    float sheen = .8f + .2f * sin(21 * v + 4 * u);
    base = (m == 31   ? V{.053f, .135f, .029f}
            : m == 34 ? V{.108f, .204f, .038f}
                      : V{.123f, .185f, .034f}) *
           (ribs * sheen);
    gloss = .048f;
    rough = .17f;
    break;
  }
  case 41:
    base = {.041f, .022f, .015f};
    break;
  case 42:
    base = {.30f, .169f, .079f};
    break;
  case 43:
    base = {.018f, .016f, .016f};
    gloss = .062f;
    rough = .145f;
    break;
  case 35:
    base = {.03f, .016f, .008f};
    break;
  }
  V orig = p + n * .002f;
  float wall = max(x - 6.64f, z - 7.56f);
  float cove = expf(-3.7f * sqrtf(sq(y - 5.45f) + sq(wall)));
  float strips =
      expf(-5.1f * sqrtf(sq(x - 3.14f) + sq(p.z + 7.64f))) * smooth(.12f, .62f, y) * smooth(5.58f, 5.08f, y);
  float baseboard = expf(-8.f * sqrtf(sq(wall - .14f) + sq(y - .28f)));
  float bench = expf(-sq(p.z - 1.72f) * .51f - sq(p.x) * .22f);
  V ambient = V{.159f, .143f, .136f} * (1.f + .35f * n.y) +
              V{1.f, .61f, .32f} * (3.08f * cove + 3.45f * strips + .34f * baseboard);
  ambient += V{.55f, .45f, .37f} * (bench * sat(n.y + .15f));
  if (stone)
    ambient += V{.25f, .15f, .08f} * (expf(-1.4f * abs(wall)) + .6f * expf(-.5f * sq(p.z + 5.88f)));
  // Feathered wall wash above each frame. Angled down from the tracks.
  if (m == 4 || m == 15 || m == 37) {
    float dz = min(abs(p.z - 4.82f), min(abs(p.z - .58f), abs(p.z + 3.72f)));
    float a = x > 6.f ? dz : x - .69f;
    float ctr = x > 6.f ? 3.92f : 4.66f;
    float cone = expf(-sq(a / (.41f + .22f * max(0.f, 5.f - y))) - sq((y - ctr) * .95f));
    if (x > 6.f || p.z < -7.f)
      ambient += V{1.f, .63f, .38f} * cone * (m == 37 ? .08f : m == 4 ? 2.16f : 1.55f);
    if (p.z < -7.3f)
      ambient += V{.97f, .53f, .25f} * expf(-sq((x - 4.6f) * .92f) - sq((y - 2.7f) * .78f));
  }
  if (m == 4)
    ambient += V{.36f, .225f, .122f} * expf(-sq((x - 2.67f) * 6.f));
  if (m == 37)
    ambient += V{.32f, .21f, .09f} * expf(-sq(y - 3.74f));
  if (m == 11 || m == 43)
    ambient += V{.56f, .38f, .19f} * (.45f + .55f * n.y);
  float ao = 1;
  if (depth != 1 || m == 15 || stone) {
    V t = disk(n, 1.f);
    float r = stone ? 1.52f : .82f;
    Hit h = trace(orig, t + n * sqrtf(max(0.f, 1 - dot(t, t))), r);
    ao = 1.f - .86f * sq(1 - h.t / r);
  }
  V direct = {}, spec = {};
  if (stone) {
    ambient *= 1.f - .79f * expf(-sq(max(0.f, x - 1.11f) * 1.9f) - sq((p.z - 1.72f) * 1.6f));
    ambient *= 1.f - .82f * expf(-sq((x - 4.62f) * 1.44f) - sq((p.z + 6.18f) * 1.44f));
    direct += V{9.5f, 8.94f, 8.62f} * sunSlit(p);
  } else if (y < 5.7f) {
    for (auto &l : lights) {
      V delta = l.p - p;
      float dist = len(delta);
      V L = delta / max(.0001f, dist);
      float cosA = -dot(l.d, L);
      if (cosA < .62f)
        continue;
      bool plants = fabsf(l.p.x) > 3 && fabsf(l.p.x) < 4;
      bool hero = l.p.z < -4.8f;
      float falloff = expf((cosA - 1) * (plants ? 17.f : hero ? 17.f : 20.f)) * smooth(.69f, .916f, cosA);
      float energy = (plants ? 32.f : hero ? 61.f : 48.f) * falloff / (dist * dist + .25f);
      if (energy < .001f)
        continue;
      float nl = dot(n, L);
      if (!leaf && nl <= 0)
        continue;
      if (depth != 1) {
        V target = l.p + disk(l.d, .139f) - orig;
        if (trace(orig, unit(target), len(target) - .08f).id >= 0)
          continue;
      }
      V radiance = (plants ? V{1, .86f, .65f} : V{1, .69f, .434f}) * energy;
      direct += radiance * (nl > 0 ? nl : .4f * abs(nl));
      if (gloss > 0 && nl > 0)
        spec += radiance * (gloss * 12.f * powf(sat(dot(refl, L)), leaf ? 42.f : 65.f));
    }
  }
  if (m == 11 || m == 9 || m == 43 || metal || leaf) {
    float wash = powf(sat(dot(refl, unit(V{.57f, .65f, .62f}))), 12.f) +
                 .62f * powf(sat(dot(refl, unit(V{-.78f, .42f, -.2f}))), 18.f);
    spec += V{1, .83f, .65f} * gloss * wash * (metal ? 1.8f : .97f);
  }
  if (metal && x > 6.55f && y > 4.6f)
    base *= .36f;
  if (metal && y < .56f && x < 2.f) {
    base *= .44f;
    gloss = .16f;
  }
  if (metal && x > 6.55f && std::min(abs(z - 1.6f), abs(z - 2.74f)) < .32f)
    gloss = .18f;
  if (metal && x > 6.55f && abs(n.x) > .95f) {
    base *= .43f;
    spec *= .45f;
  }
  if (m == 9) {
    // Softbox glancing across the leather and its rolled edge.
    spec += V{.15f, .119f, .095f} * expf(-sq((refl.z + .89f) * 8.f) - sq((refl.x - .35f) * 3.f));
  }
  if (m == 43 || m == 11) {
    float strip = expf(-sq((n.x - .48f) * 13.f)) + .38f * expf(-sq((n.x + .73f) * 10.f));
    spec += V{.049f, .035f, .023f} * strip;
  }
  V color = base * (ambient * ao + direct) + spec;
  if (depth == 2 && metal)
    color += V{.105f, .068f, .039f} * (.5f + .5f * abs(n.y));
  if (gloss > 0 && depth == 0) {
    V reflected = ray(orig, unit(refl + disk(refl, rough)), 1);
    if (!stone)
      reflected = lo(reflected, V{.64f, .52f, .42f});
    color += reflected * gloss * (metal ? V{1, .76f, .47f} : V{1, 1, 1});
  }
  return hi(color, V{});
}
V ray(V p, V d, int depth) {
  auto h = trace(p, d);
  if (h.id < 0)
    return {.008f, .009f, .011f};
  auto &tri = tris[h.id];
  auto &a = vertices[tri.a], &b = vertices[tri.b], &c = vertices[tri.c];
  float w = 1 - h.u - h.v;
  V n = unit(a.n() * w + b.n() * h.u + c.n() * h.v);
  if (dot(n, d) > 0)
    n = -n;
  return shade(p + h.t * d, n, -d, tri.m, a.u * w + b.u * h.u + c.u * h.v, a.v * w + b.v * h.u + c.v * h.v,
               depth);
}
unsigned char encode(float x) {
  x = max(0.f, x);
  if (x > .78f)
    x = 1.f - .22f * expf(-4.54545f * (x - .78f));
  return clamp(int(255 * sqrtf(x) + .5f), 0, 255);
}
template <typename F> void parallel(int rows, F fn) {
  atomic<int> next{0};
  vector<thread> workers;
  for (int i = 0; i < 8; i++)
    workers.emplace_back([&] {
      int row;
      while ((row = next++) < rows) {
        seed = unsigned(row + 1) * 2654435761u;
        fn(row);
      }
    });
  for (auto &t : workers)
    t.join();
}
struct Camera {
  V at;
  float yaw, fov, shift;
};
Camera views[] = {{{0, 1.79f, 6.66f}, 0, 77, .028f},
                  {{5.45f, 1.57f, 5.94f}, -.65f, 81, .034f},
                  {{-5.73f, 1.38f, -1.89f}, .86f, 75, .077f},
                  {{0, 1.8f, 6.42f}, 0, 86, .064f}};
void save(const string &path, const vector<unsigned char> &out) {
  auto f = fopen(path.c_str(), "wb");
  if (!f || fwrite(out.data(), 1, out.size(), f) != out.size() || fclose(f) != 0) {
    perror(path.c_str());
    exit(8);
  }
}
void render(const char *file, int width, int samples, int shot) {
  int height = width * 9 / 16;
  vector<unsigned char> out(width * height * 3);
  auto [at, yaw, fov, shift] = views[shot];
  V d = {sinf(yaw), 0, -cosf(yaw)}, right = {cosf(yaw), 0, sinf(yaw)};
  float scale = 2 * tanf(fov * .00872664626f);
  parallel(height, [&](int y) {
    for (int x = 0; x < width; x++) {
      V acc = {};
      float offset = rng();
      for (int s = 0; s < samples; s++) {
        float a = (x + (s + rng()) / samples) / width - .5f,
              b = (height * .5f - y - frac(s * .61803399f + offset)) / width;
        acc += ray(at, unit(d + right * (a * scale) + V{0, b * scale + shift, 0}), 0);
      }
      for (int c = 0; c < 3; c++)
        out[3 * (width * y + x) + c] = encode(acc[c] / samples);
    }
  });
  save(file, out);
}
// The atlas uses world projection. Each strip has a 10 cm bleed border.
// Sample contact visibility and real cast shadows outside the receiver plane.
void bake(int samples) {
  vector<unsigned char> colors(vertices.size() * 3);
  parallel(vertices.size(), [&](int i) {
    auto &v = vertices[i];
    int m = materials[i];
    if (m >= 24 && m <= 30)
      return;
    V p = v.p(), n = unit(v.n()), eye = unit(V{.35f, 1.66f, 5.71f} - p);
    if ((m == 31 || m == 34) && dot(eye, n) < 0)
      n = -n;
    V col = {};
    for (int s = 0; s < samples; s++)
      col += shade(p, n, eye, m, v.u, v.v, 2);
    for (int c = 0; c < 3; c++)
      colors[3 * i + c] = encode(col[c] / samples);
  });
  save("colors.rgb", colors);
  for (int atlas = 0; atlas < 3; atlas++) {
    int width = atlas == 0 ? 2048 : atlas == 1 ? 1536 : 768;
    int height = atlas == 1 ? 2304 : width;
    vector<unsigned char> out(width * height * 3);
    parallel(height, [&](int y) {
      for (int x = 0; x < width; x++) {
        V col = {};
        int count = atlas == 2 ? max(1, samples / 3) : samples;
        for (int s = 0; s < count; s++) {
          float u = (x + rng()) / width - .5f, v = (y + rng()) / height;
          V p, n;
          int m;
          if (atlas == 1) {
            float along = u * 16.8f, h = 6.1f - 6.4f * frac(v * 4);
            switch (int(4 * v)) {
            case 0:
              p = {-6.815f, h, along};
              n = {1, 0, 0};
              m = 15;
              break;
            case 1:
              p = {6.815f, h, along};
              n = {-1, 0, 0};
              m = 15;
              break;
            case 2: {
              bool panel = fabsf(along) < 2.78f && h > .46f && h < 5.34f;
              p = {along, h, panel ? -7.636f : -7.846f};
              n = {0, 0, 1};
              m = panel ? 4 : 15;
              break;
            }
            default:
              p = {along, h, 7.846f};
              n = {0, 0, -1};
              m = 15;
            }
          } else {
            p = {u * 14.6f, atlas == 0 ? .0355f : 5.798f, (v - .5f) * 16.4f};
            m = atlas == 0 ? (int(floorf(p.x / 3.4f) + floorf(p.z / 1.92f)) & 1 ? 5 : 6) : 1;
            n = atlas == 0 ? V{0, 1, 0} : V{0, -1, 0};
          }
          col += shade(p, n, unit(V{0, 1.8f, 6.42f} - p), m, 0, 0, 2);
        }
        for (int c = 0; c < 3; c++)
          out[3 * (width * y + x) + c] = encode(col[c] / count);
      }
    });
    save("atlas" + to_string(atlas) + ".rgb", out);
  }
}
int main(int argc, char **argv) {
  if (argc == 3 && string(argv[1]) == "bake" && atoi(argv[2]) > 0) {
    load();
    bake(atoi(argv[2]));
    return 0;
  }
  if (argc != 5 || atoi(argv[2]) < 16 || atoi(argv[2]) > 16384 || atoi(argv[3]) <= 0 || atoi(argv[4]) < 0 ||
      atoi(argv[4]) >= int(std::size(views))) {
    fprintf(stderr, "Use render bake samples or render file.rgb width samples camera-index\n");
    return 1;
  }
  load();
  render(argv[1], atoi(argv[2]), atoi(argv[3]), atoi(argv[4]));
}
