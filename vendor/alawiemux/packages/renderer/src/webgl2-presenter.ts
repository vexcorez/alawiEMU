import type { ShaderId } from '@alawiemux/types';
import { GLSL_FRAGMENT_SOURCES, GLSL_VERTEX_SOURCE } from './shaders';

export type RenderSurface = OffscreenCanvas | HTMLCanvasElement;

export interface BackendPresenter {
  readonly backend: 'webgpu' | 'webgl2' | 'canvas2d';
  setShader(shader: ShaderId): void;
  present(rgba: Uint8ClampedArray, width: number, height: number): void;
  resize(viewportWidth: number, viewportHeight: number): void;
  destroy(): void;
}

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) {
    throw new Error('Failed to allocate WebGL2 shader object');
  }
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) ?? 'unknown compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${log}`);
  }
  return shader;
}

function linkProgram(gl: WebGL2RenderingContext, fragmentSource: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, GLSL_VERTEX_SOURCE);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (program === null) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    throw new Error('Failed to create WebGL2 program');
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(`WebGL2 program link failed: ${log}`);
  }
  return program;
}

export class WebGl2Presenter implements BackendPresenter {
  readonly backend = 'webgl2' as const;
  private readonly gl: WebGL2RenderingContext;
  private readonly programs = new Map<ShaderId, WebGLProgram>();
  private readonly texture: WebGLTexture;
  private readonly vao: WebGLVertexArrayObject;
  private activeShader: ShaderId = 'sharp-integer';
  private texWidth = 0;
  private texHeight = 0;

  static create(surface: RenderSurface, initialShader: ShaderId): WebGl2Presenter | null {
    const ctx = surface.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;

    if (ctx === null) {
      return null;
    }

    try {
      return new WebGl2Presenter(ctx, initialShader);
    } catch {
      return null;
    }
  }

  private constructor(gl: WebGL2RenderingContext, initialShader: ShaderId) {
    this.gl = gl;
    this.activeShader = initialShader;

    const shaderIds: readonly ShaderId[] = ['sharp-integer', 'crt-aperture', 'lcd-grid'];
    for (const id of shaderIds) {
      this.programs.set(id, linkProgram(gl, GLSL_FRAGMENT_SOURCES[id]));
    }

    const texture = gl.createTexture();
    const vao = gl.createVertexArray();
    if (texture === null || vao === null) {
      throw new Error('Failed to allocate WebGL2 texture or VAO');
    }

    this.texture = texture;
    this.vao = vao;

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
  }

  resize(viewportWidth: number, viewportHeight: number): void {
    this.gl.viewport(0, 0, Math.max(1, viewportWidth), Math.max(1, viewportHeight));
  }

  present(rgba: Uint8ClampedArray, width: number, height: number): void {
    const gl = this.gl;
    const program = this.programs.get(this.activeShader);
    if (program === undefined) {
      return;
    }

    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    if (width !== this.texWidth || height !== this.texHeight) {
      this.texWidth = width;
      this.texHeight = height;
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    } else {
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    }

    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(program);
    gl.bindVertexArray(this.vao);

    const frameLoc = gl.getUniformLocation(program, 'uFrame');
    const sourceLoc = gl.getUniformLocation(program, 'uSourceSize');
    const viewLoc = gl.getUniformLocation(program, 'uViewportSize');

    gl.uniform1i(frameLoc, 0);
    gl.uniform2f(sourceLoc, width, height);
    gl.uniform2f(viewLoc, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  destroy(): void {
    const gl = this.gl;
    for (const program of this.programs.values()) {
      gl.deleteProgram(program);
    }
    this.programs.clear();
    gl.deleteTexture(this.texture);
    gl.deleteVertexArray(this.vao);
  }
}
