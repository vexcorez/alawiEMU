import type { ShaderId } from '@alawiemux/types';
import { WGSL_SHADER_SOURCES } from './shaders';
import type { BackendPresenter, RenderSurface } from './webgl2-presenter';

interface GpuCanvasContextLike {
  configure(config: { device: unknown; format: string; alphaMode?: string }): void;
  getCurrentTexture(): { createView(): unknown };
}

interface GpuDeviceLike {
  createShaderModule(desc: { code: string }): unknown;
  createRenderPipeline(desc: Record<string, unknown>): unknown;
  createSampler(desc: Record<string, unknown>): unknown;
  createBuffer(desc: { size: number; usage: number }): unknown;
  createTexture(desc: Record<string, unknown>): {
    createView(): unknown;
    destroy(): void;
  };
  createBindGroup(desc: Record<string, unknown>): unknown;
  createCommandEncoder(): {
    beginRenderPass(desc: Record<string, unknown>): {
      setPipeline(p: unknown): void;
      setBindGroup(index: number, group: unknown): void;
      draw(vertexCount: number): void;
      end(): void;
    };
    finish(): unknown;
  };
  queue: {
    writeTexture(
      dest: { texture: unknown },
      data: ArrayBufferView,
      layout: { bytesPerRow: number; rowsPerImage: number },
      size: { width: number; height: number }
    ): void;
    writeBuffer(buffer: unknown, offset: number, data: ArrayBufferView): void;
    submit(commands: unknown[]): void;
  };
  destroy(): void;
}

interface NavigatorGpuLike {
  requestAdapter(): Promise<{ requestDevice(): Promise<GpuDeviceLike> } | null>;
  getPreferredCanvasFormat(): string;
}

export class WebGpuPresenter implements BackendPresenter {
  readonly backend = 'webgpu' as const;
  private readonly device: GpuDeviceLike;
  private readonly ctx: GpuCanvasContextLike;
  private readonly pipelines = new Map<ShaderId, unknown>();
  private readonly sampler: unknown;
  private readonly uniformBuffer: unknown;
  private readonly surface: RenderSurface;
  private texture: { createView(): unknown; destroy(): void } | null = null;
  private bindGroups = new Map<ShaderId, unknown>();
  private activeShader: ShaderId;
  private texWidth = 0;
  private texHeight = 0;

  static async create(
    surface: RenderSurface,
    initialShader: ShaderId
  ): Promise<WebGpuPresenter | null> {
    if (typeof navigator === 'undefined') {
      return null;
    }
    const gpu = (navigator as Navigator & { gpu?: NavigatorGpuLike }).gpu;
    if (gpu === undefined) {
      return null;
    }

    try {
      const adapter = await gpu.requestAdapter();
      if (adapter === null) {
        return null;
      }
      const device = (await adapter.requestDevice()) as unknown as GpuDeviceLike;
      const ctx = surface.getContext('webgpu') as unknown as GpuCanvasContextLike | null;
      if (ctx === null) {
        device.destroy();
        return null;
      }
      const format = gpu.getPreferredCanvasFormat();
      ctx.configure({ device, format, alphaMode: 'opaque' });
      return new WebGpuPresenter(surface, device, ctx, format, initialShader);
    } catch {
      return null;
    }
  }

  private constructor(
    surface: RenderSurface,
    device: GpuDeviceLike,
    ctx: GpuCanvasContextLike,
    format: string,
    initialShader: ShaderId
  ) {
    this.surface = surface;
    this.device = device;
    this.ctx = ctx;
    this.activeShader = initialShader;

    this.sampler = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });
    // GPUBufferUsage.UNIFORM (0x40) | GPUBufferUsage.COPY_DST (0x08)
    this.uniformBuffer = device.createBuffer({ size: 16, usage: 0x48 });

    const shaderIds: readonly ShaderId[] = ['sharp-integer', 'crt-aperture', 'lcd-grid'];
    for (const id of shaderIds) {
      const module = device.createShaderModule({ code: WGSL_SHADER_SOURCES[id] });
      const pipeline = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module, entryPoint: 'vsMain' },
        fragment: { module, entryPoint: 'fsMain', targets: [{ format }] },
        primitive: { topology: 'triangle-strip' },
      });
      this.pipelines.set(id, pipeline);
    }
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
  }

  resize(_viewportWidth: number, _viewportHeight: number): void {
    // WebGPU canvas texture automatically tracks canvas width/height.
  }

  present(rgba: Uint8ClampedArray, width: number, height: number): void {
    if (this.texture === null || width !== this.texWidth || height !== this.texHeight) {
      this.texture?.destroy();
      this.texWidth = width;
      this.texHeight = height;
      // GPUTextureUsage.TEXTURE_BINDING (0x04) | COPY_DST (0x02)
      this.texture = this.device.createTexture({
        size: { width, height },
        format: 'rgba8unorm',
        usage: 0x06,
      });
      this.bindGroups.clear();
    }

    this.device.queue.writeTexture(
      { texture: this.texture },
      rgba,
      { bytesPerRow: width * 4, rowsPerImage: height },
      { width, height }
    );

    const uniforms = new Float32Array([width, height, this.surface.width, this.surface.height]);
    this.device.queue.writeBuffer(this.uniformBuffer, 0, uniforms);

    const pipeline = this.pipelines.get(this.activeShader) as
      { getBindGroupLayout(index: number): unknown } | undefined;
    if (pipeline === undefined) {
      return;
    }

    let bindGroup = this.bindGroups.get(this.activeShader);
    if (bindGroup === undefined) {
      bindGroup = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.sampler },
          { binding: 1, resource: this.texture.createView() },
          { binding: 2, resource: { buffer: this.uniformBuffer } },
        ],
      });
      this.bindGroups.set(this.activeShader, bindGroup);
    }

    const encoder = this.device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.ctx.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0.04, g: 0.05, b: 0.06, a: 1.0 },
        },
      ],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindGroup);
    pass.draw(4);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  destroy(): void {
    this.texture?.destroy();
    this.texture = null;
    this.bindGroups.clear();
    this.device.destroy();
  }
}
