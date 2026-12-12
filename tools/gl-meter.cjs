// 由 Playwright 在页面启动前注入。统计 WebGL2 请求的存储量，不含驱动开销和帧缓冲。
module.exports = function installMeter() {
  const proto = WebGL2RenderingContext.prototype;
  const sizes = new WeakMap();
  const cubeFaces = new WeakMap();
  const stats = { bufferBytes: 0, textureBytes: 0, peakBytes: 0, freedBytes: 0, unsupported: 0 };
  window.glMeter = () => ({ ...stats });

  function watch(method, record) {
    const original = proto[method];
    proto[method] = function (...args) {
      const result = original.apply(this, args);
      record.apply(this, args);
      return result;
    };
  }

  function resize(key, object, bytes) {
    if (!object) return;
    const old = sizes.get(object) || 0;
    stats[key] += bytes - old;
    stats.freedBytes += Math.max(0, old - bytes);
    stats.peakBytes = Math.max(stats.peakBytes, stats.bufferBytes + stats.textureBytes);
    sizes.set(object, bytes);
  }

  watch('bufferData', function (target, data, usage, offset = 0, length = 0) {
    if (data == null) return;
    let binding;
    if (target === this.ARRAY_BUFFER) binding = this.ARRAY_BUFFER_BINDING;
    else if (target === this.ELEMENT_ARRAY_BUFFER) binding = this.ELEMENT_ARRAY_BUFFER_BINDING;
    else if (target === this.UNIFORM_BUFFER) binding = this.UNIFORM_BUFFER_BINDING;
    else return stats.unsupported++;
    const stride = data.BYTES_PER_ELEMENT || 1;
    const bytes = typeof data === 'number' ? data : length ? length * stride : data.byteLength - offset * stride;
    resize('bufferBytes', this.getParameter(binding), bytes);
  });
  watch('deleteBuffer', buffer => resize('bufferBytes', buffer, 0));

  // r187 的中间渲染目标和后处理还会分配颜色、深度和半浮点贴图。
  function texture(target, levels, format, width, height) {
    const stride = format === this.R8 ? 1 : format === this.RGBA16F ? 8 :
      [this.RGBA8, this.SRGB8_ALPHA8, this.R32F, this.RG16F, this.DEPTH_COMPONENT24,
        this.DEPTH_COMPONENT32F].includes(format) ? 4 : 0;
    if (target !== this.TEXTURE_2D || !stride) {
      stats.unsupported++;
      return;
    }
    let bytes = 0;
    for (let i = 0; i < levels; i++) {
      bytes += width * height * stride;
      width = Math.max(1, width >> 1);
      height = Math.max(1, height >> 1);
    }
    resize('textureBytes', this.getParameter(this.TEXTURE_BINDING_2D), bytes);
  }
  watch('texStorage2D', texture);
  watch('texImage2D', function (target, level, format, width, height) {
    if (width === 1 && height === 1 && format === this.RGBA) return;
    // Three 为预滤波环境图逐面分配半浮点立方体，同一面同一层可能重新指定大小。
    if (target>=this.TEXTURE_CUBE_MAP_POSITIVE_X && target<=this.TEXTURE_CUBE_MAP_NEGATIVE_Z &&
        format===this.RGBA16F && typeof width==='number') {
      const tex=this.getParameter(this.TEXTURE_BINDING_CUBE_MAP);
      if (!tex) return stats.unsupported++;
      if (!cubeFaces.has(tex)) cubeFaces.set(tex,new Map());
      const faces=cubeFaces.get(tex);
      faces.set(target+':'+level,width*height*8);
      resize('textureBytes',tex,[...faces.values()].reduce((a,b)=>a+b,0));
      return;
    }
    if (level !== 0 || typeof width !== 'number') return stats.unsupported++;
    texture.call(this, target, 1, format, width, height);
  });
  watch('deleteTexture', texture => resize('textureBytes', texture, 0));
  // 忽略 Three.js 初始化的 1×1 空纹理，出现其它分配路径时标记统计不完整。
  for (const method of ['texImage3D', 'texStorage3D']) {
    watch(method, (target, level, format, w, h) => {
      if (w !== 1 || h !== 1) stats.unsupported++;
    });
  }
};
