import type { ShaderId } from '@alawiemux/types';

export const GLSL_VERTEX_SOURCE = `#version 300 es
precision highp float;
const vec2 POS[4] = vec2[4](
  vec2(-1.0, -1.0),
  vec2( 1.0, -1.0),
  vec2(-1.0,  1.0),
  vec2( 1.0,  1.0)
);
const vec2 UV[4] = vec2[4](
  vec2(0.0, 1.0),
  vec2(1.0, 1.0),
  vec2(0.0, 0.0),
  vec2(1.0, 0.0)
);
out vec2 vUv;
void main() {
  vUv = UV[gl_VertexID];
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

export const GLSL_FRAGMENT_SOURCES: Record<ShaderId, string> = {
  'sharp-integer': `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform vec2 uSourceSize;
uniform vec2 uViewportSize;
in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 texel = floor(vUv * uSourceSize) + 0.5;
  vec4 color = texture(uFrame, texel / uSourceSize);
  fragColor = vec4(color.rgb, 1.0);
}
`,
  'crt-aperture': `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform vec2 uSourceSize;
uniform vec2 uViewportSize;
in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float r2 = dot(centered, centered);
  vec2 warped = centered * (1.0 + 0.035 * r2);
  vec2 uv = warped * 0.5 + 0.5;

  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
    fragColor = vec4(0.03, 0.04, 0.05, 1.0);
    return;
  }

  vec3 base = texture(uFrame, uv).rgb;
  float scanPhase = fract(uv.y * uSourceSize.y);
  float scanline = 0.78 + 0.22 * cos((scanPhase - 0.5) * 6.2831853);

  float col = mod(floor(uv.x * uViewportSize.x), 3.0);
  vec3 mask = vec3(
    col < 0.5 ? 1.06 : 0.90,
    (col >= 0.5 && col < 1.5) ? 1.06 : 0.90,
    col >= 1.5 ? 1.06 : 0.90
  );

  float vignette = clamp(1.0 - 0.16 * r2, 0.72, 1.0);
  fragColor = vec4(base * scanline * mask * vignette, 1.0);
}
`,
  'lcd-grid': `#version 300 es
precision highp float;
uniform sampler2D uFrame;
uniform vec2 uSourceSize;
uniform vec2 uViewportSize;
in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 pixelPos = vUv * uSourceSize;
  vec2 fracPos = fract(pixelPos);
  vec3 base = texture(uFrame, (floor(pixelPos) + 0.5) / uSourceSize).rgb;

  float edgeX = smoothstep(0.0, 0.09, fracPos.x) * (1.0 - smoothstep(0.91, 1.0, fracPos.x));
  float edgeY = smoothstep(0.0, 0.09, fracPos.y) * (1.0 - smoothstep(0.91, 1.0, fracPos.y));
  float cellMask = mix(0.68, 1.0, edgeX * edgeY);

  fragColor = vec4(base * cellMask, 1.0);
}
`,
};

export const WGSL_SHADER_SOURCES: Record<ShaderId, string> = {
  'sharp-integer': `
struct Uniforms {
  sourceSize: vec2<f32>,
  viewportSize: vec2<f32>,
};
@group(0) @binding(0) var frameSampler: sampler;
@group(0) @binding(1) var frameTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VsOut {
  var positions = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0)
  );
  var uvs = array<vec2<f32>, 4>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0)
  );
  var out: VsOut;
  out.pos = vec4<f32>(positions[vid], 0.0, 1.0);
  out.uv = uvs[vid];
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let texel = (floor(in.uv * uniforms.sourceSize) + vec2<f32>(0.5)) / uniforms.sourceSize;
  let color = textureSample(frameTexture, frameSampler, texel);
  return vec4<f32>(color.rgb, 1.0);
}
`,
  'crt-aperture': `
struct Uniforms {
  sourceSize: vec2<f32>,
  viewportSize: vec2<f32>,
};
@group(0) @binding(0) var frameSampler: sampler;
@group(0) @binding(1) var frameTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VsOut {
  var positions = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0)
  );
  var uvs = array<vec2<f32>, 4>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0)
  );
  var out: VsOut;
  out.pos = vec4<f32>(positions[vid], 0.0, 1.0);
  out.uv = uvs[vid];
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let centered = in.uv * 2.0 - vec2<f32>(1.0);
  let r2 = dot(centered, centered);
  let uv = (centered * (1.0 + 0.035 * r2)) * 0.5 + vec2<f32>(0.5);
  let base = textureSample(frameTexture, frameSampler, clamp(uv, vec2<f32>(0.0), vec2<f32>(1.0))).rgb;
  let scanPhase = fract(uv.y * uniforms.sourceSize.y);
  let scanline = 0.78 + 0.22 * cos((scanPhase - 0.5) * 6.2831853);
  let vignette = clamp(1.0 - 0.16 * r2, 0.72, 1.0);
  return vec4<f32>(base * scanline * vignette, 1.0);
}
`,
  'lcd-grid': `
struct Uniforms {
  sourceSize: vec2<f32>,
  viewportSize: vec2<f32>,
};
@group(0) @binding(0) var frameSampler: sampler;
@group(0) @binding(1) var frameTexture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> uniforms: Uniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vsMain(@builtin(vertex_index) vid: u32) -> VsOut {
  var positions = array<vec2<f32>, 4>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0,  1.0)
  );
  var uvs = array<vec2<f32>, 4>(
    vec2<f32>(0.0, 1.0),
    vec2<f32>(1.0, 1.0),
    vec2<f32>(0.0, 0.0),
    vec2<f32>(1.0, 0.0)
  );
  var out: VsOut;
  out.pos = vec4<f32>(positions[vid], 0.0, 1.0);
  out.uv = uvs[vid];
  return out;
}

@fragment
fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let pixelPos = in.uv * uniforms.sourceSize;
  let fracPos = fract(pixelPos);
  let base = textureSample(frameTexture, frameSampler, (floor(pixelPos) + vec2<f32>(0.5)) / uniforms.sourceSize).rgb;
  let edgeX = smoothstep(0.0, 0.09, fracPos.x) * (1.0 - smoothstep(0.91, 1.0, fracPos.x));
  let edgeY = smoothstep(0.0, 0.09, fracPos.y) * (1.0 - smoothstep(0.91, 1.0, fracPos.y));
  let cellMask = mix(0.68, 1.0, edgeX * edgeY);
  return vec4<f32>(base * cellMask, 1.0);
}
`,
};
