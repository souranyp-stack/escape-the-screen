/**
 * Reads a few numbers back from the GPU without ever waiting for it. The library's own version asks the driver several
 * questions first, and each of those holds the page until the GPU has caught up, which drops frames on a busy machine.
 * Here the copy is queued behind a fence, and collected on a later frame once the fence has passed.
 */
export class Readback {
  private buffer: WebGLBuffer | null = null; private fence: WebGLSync | null = null; private polls = 0;
  private done: ((v: Float32Array) => void) | null = null;
  constructor(private readonly floats: number) {}
  get busy(): boolean { return this.done !== null; }

  /** Copies from the framebuffer bound right now: a row of RGBA floats. */
  ask(gl: WebGL2RenderingContext, done: (v: Float32Array) => void): void {
    if (this.done) return;
    this.buffer = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.bufferData(gl.PIXEL_PACK_BUFFER, this.floats * 4, gl.STREAM_READ); // a new one each time: Chrome reads a reused one the slow way
    gl.readPixels(0, 0, this.floats / 4, 1, gl.RGBA, gl.FLOAT, 0); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); this.done = done; this.polls = 0; gl.flush();
  }

  /** Once a frame. */
  poll(gl: WebGL2RenderingContext): void {
    if (!this.done || !this.fence || ++this.polls < 3) return;
    if (gl.getSyncParameter(this.fence, gl.SYNC_STATUS) !== gl.SIGNALED) return;
    const v = new Float32Array(this.floats), done = this.done;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.buffer); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, v); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(this.buffer); this.buffer = null; gl.deleteSync(this.fence); this.fence = null; this.done = null; done(v);
  }

  /** The answer is no longer wanted. */
  ignore(): void { if (this.done) this.done = () => undefined; }
  /** The context is gone, and its objects with it. */
  forget(): void { this.fence = null; this.buffer = null; this.done = null; }
}
