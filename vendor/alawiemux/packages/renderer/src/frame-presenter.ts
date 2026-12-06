import type { RendererBackend, ShaderId, WatermarkMode } from '@alawiemux/types';
import { CanvasBrandingCompositor } from './canvas-branding';
import { Canvas2dPresenter } from './canvas2d-presenter';
import { type BackendPresenter, type RenderSurface, WebGl2Presenter } from './webgl2-presenter';
import { WebGpuPresenter } from './webgpu-presenter';

export interface FramePresenterOptions {
  readonly surface: RenderSurface;
  readonly shader?: ShaderId;
  readonly preferWebGpu?: boolean;
  readonly watermark?: WatermarkMode;
}

export class FramePresenter {
  private readonly presenter: BackendPresenter;
  private readonly branding: CanvasBrandingCompositor;
  private activeShader: ShaderId;

  private constructor(presenter: BackendPresenter, shader: ShaderId, watermark: WatermarkMode) {
    this.presenter = presenter;
    this.activeShader = shader;
    this.branding = new CanvasBrandingCompositor(watermark);
  }

  static async create(options: FramePresenterOptions): Promise<FramePresenter> {
    const shader = options.shader ?? 'sharp-integer';
    const watermark = options.watermark ?? 'boot-only';

    if (options.preferWebGpu !== false) {
      const webgpu = await WebGpuPresenter.create(options.surface, shader);
      if (webgpu !== null) {
        return new FramePresenter(webgpu, shader, watermark);
      }
    }

    const webgl2 = WebGl2Presenter.create(options.surface, shader);
    if (webgl2 !== null) {
      return new FramePresenter(webgl2, shader, watermark);
    }

    const canvas2d = Canvas2dPresenter.create(options.surface, shader);
    if (canvas2d !== null) {
      return new FramePresenter(canvas2d, shader, watermark);
    }

    throw new Error('RENDERER_INIT_FAILED: No WebGPU, WebGL2, or Canvas2D context available');
  }

  get backend(): RendererBackend {
    return this.presenter.backend;
  }

  get shader(): ShaderId {
    return this.activeShader;
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
    this.presenter.setShader(shader);
  }

  setWatermark(mode: WatermarkMode): void {
    this.branding.setMode(mode);
  }

  triggerBootSplash(): void {
    this.branding.triggerBootSplash();
  }

  resize(width: number, height: number): void {
    this.presenter.resize(width, height);
  }

  present(rgba: Uint8ClampedArray, width: number, height: number): void {
    const branded = this.branding.composite(rgba, width, height);
    this.presenter.present(branded, width, height);
  }

  destroy(): void {
    this.presenter.destroy();
  }
}
