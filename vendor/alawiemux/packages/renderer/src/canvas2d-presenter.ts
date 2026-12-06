import type { ShaderId } from '@alawiemux/types';
import type { BackendPresenter, RenderSurface } from './webgl2-presenter';

export class Canvas2dPresenter implements BackendPresenter {
  readonly backend = 'canvas2d' as const;
  private readonly ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  private readonly surface: RenderSurface;
  private stagingCanvas: OffscreenCanvas | HTMLCanvasElement | null = null;
  private stagingCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private imageData: ImageData | null = null;
  private activeShader: ShaderId;

  static create(surface: RenderSurface, initialShader: ShaderId): Canvas2dPresenter | null {
    const ctx = surface.getContext('2d', { alpha: false }) as
      CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (ctx === null) {
      return null;
    }
    return new Canvas2dPresenter(surface, ctx, initialShader);
  }

  private constructor(
    surface: RenderSurface,
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    initialShader: ShaderId
  ) {
    this.surface = surface;
    this.ctx = ctx;
    this.activeShader = initialShader;
  }

  setShader(shader: ShaderId): void {
    this.activeShader = shader;
  }

  resize(_viewportWidth: number, _viewportHeight: number): void {
    this.ctx.imageSmoothingEnabled = false;
  }

  present(rgba: Uint8ClampedArray, width: number, height: number): void {
    if (
      this.stagingCanvas === null ||
      this.stagingCanvas.width !== width ||
      this.stagingCanvas.height !== height
    ) {
      this.stagingCanvas =
        typeof OffscreenCanvas !== 'undefined'
          ? new OffscreenCanvas(width, height)
          : document.createElement('canvas');
      this.stagingCanvas.width = width;
      this.stagingCanvas.height = height;
      this.stagingCtx = this.stagingCanvas.getContext('2d', { alpha: false }) as
        CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      this.imageData = this.stagingCtx?.createImageData(width, height) ?? null;
    }

    if (this.stagingCtx === null || this.imageData === null) {
      return;
    }

    this.imageData.data.set(rgba);
    this.stagingCtx.putImageData(this.imageData, 0, 0);

    const vw = this.surface.width;
    const vh = this.surface.height;
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.stagingCanvas as CanvasImageSource, 0, 0, vw, vh);

    if (this.activeShader === 'crt-aperture') {
      this.ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
      const step = Math.max(2, Math.floor(vh / height));
      for (let y = 0; y < vh; y += step) {
        this.ctx.fillRect(0, y, vw, Math.max(1, Math.floor(step * 0.42)));
      }
    } else if (this.activeShader === 'lcd-grid') {
      this.ctx.fillStyle = 'rgba(8, 12, 16, 0.22)';
      const stepX = Math.max(2, Math.floor(vw / width));
      const stepY = Math.max(2, Math.floor(vh / height));
      for (let x = 0; x < vw; x += stepX) {
        this.ctx.fillRect(x, 0, 1, vh);
      }
      for (let y = 0; y < vh; y += stepY) {
        this.ctx.fillRect(0, y, vw, 1);
      }
    }
  }

  destroy(): void {
    this.stagingCanvas = null;
    this.stagingCtx = null;
    this.imageData = null;
  }
}
