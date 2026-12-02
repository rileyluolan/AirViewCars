/* Render the project's retained display splats with the same covariance projection as the Metal renderer. */
(() => {
  const vertex = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 center;
  layout(location = 1) in vec3 scale;
  layout(location = 2) in vec4 rotation;
  layout(location = 3) in vec4 color;
  uniform vec3 eye, right, up, forward;
  uniform vec2 resolution, offset;
  uniform float focal;
  out vec2 samplePoint;
  out vec4 sampleColor;

  vec3 rotate(vec3 v) {
    return v + 2.0 * cross(rotation.yzw, cross(rotation.yzw, v) + rotation.x * v);
  }

  vec3 cameraCoordinates(vec3 v) {
    return vec3(dot(v, right), dot(v, up), dot(v, forward));
  }

  void main() {
    const vec2 corners[4] = vec2[](vec2(-1,-1), vec2(1,-1), vec2(-1,1), vec2(1,1));
    samplePoint = corners[gl_VertexID];
    sampleColor = color;
    vec3 point = cameraCoordinates(center - eye);
    if (point.z < 0.15) {
      gl_Position = vec4(5, 5, 0, 1);
      return;
    }

    vec3 dx = vec3(focal / point.z, 0, -focal * point.x / (point.z * point.z));
    vec3 dy = vec3(0, focal / point.z, -focal * point.y / (point.z * point.z));
    float xx = 0.3, xy = 0.0, yy = 0.3;
    for (int i = 0; i < 3; i++) {
      vec3 basis = vec3(0);
      basis[i] = scale[i];
      vec3 axis = cameraCoordinates(rotate(basis));
      vec2 projected = vec2(dot(dx, axis), dot(dy, axis));
      xx += projected.x * projected.x;
      xy += projected.x * projected.y;
      yy += projected.y * projected.y;
    }
    float radius = length(vec2((xx - yy) * 0.5, xy));
    float major = max(0.2, (xx + yy) * 0.5 + radius);
    float minor = max(0.2, (xx + yy) * 0.5 - radius);
    vec2 direction = abs(xy) > 0.0001 ? normalize(vec2(xy, major - xx))
      : (xx >= yy ? vec2(1, 0) : vec2(0, 1));
    vec2 perpendicular = vec2(-direction.y, direction.x);
    vec2 ellipse = 3.0 * (samplePoint.x * sqrt(major) * direction + samplePoint.y * sqrt(minor) * perpendicular);
    vec2 pixel = focal * point.xy / point.z + offset + ellipse;
    gl_Position = vec4(2.0 * pixel / resolution, 0.5, 1.0);
  }`;

  const fragment = `#version 300 es
  precision highp float;
  in vec2 samplePoint;
  in vec4 sampleColor;
  out vec4 pixel;
  void main() {
    float alpha = min(0.99, sampleColor.a * exp(-4.5 * dot(samplePoint, samplePoint)));
    if (alpha < 0.003) discard;
    pixel = vec4(sampleColor.rgb * alpha, alpha);
  }`;

  const stride = 16;
  const bucketCount = 768;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function cameraFor(bounds, pose, width, height) {
    const azimuth = pose.azimuth * Math.PI / 180;
    const elevation = pose.elevation * Math.PI / 180;
    const cosEl = Math.cos(elevation);
    const sinEl = Math.sin(elevation);
    const x = Math.cos(azimuth);
    const y = Math.sin(azimuth);
    const direction = [x * cosEl, y * cosEl, sinEl];
    const forward = direction.map(value => -value);
    const right = [-y, x, 0];
    const up = [-sinEl * x, -sinEl * y, cosEl];
    const [low, high] = bounds;
    const eye = low.map((value, i) => (value + high[i]) / 2 + direction[i] * pose.range);

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const bx of [low[0], high[0]]) {
      for (const by of [low[1], high[1]]) {
        for (const bz of [low[2], high[2]]) {
          const relative = [bx - eye[0], by - eye[1], bz - eye[2]];
          const depth = dot(relative, forward);
          const u = dot(relative, right) / depth;
          const v = dot(relative, up) / depth;
          minX = Math.min(minX, u);
          maxX = Math.max(maxX, u);
          minY = Math.min(minY, v);
          maxY = Math.max(maxY, v);
        }
      }
    }
    // Keep the car in frame while retaining a visible change in scale with distance.
    const rangeScale = Math.min(1.15, Math.max(.89, Math.pow(24 / pose.range, .16)));
    const focal = rangeScale * Math.min(width * .8 / (maxX - minX), height * .86 / (maxY - minY));
    return {
      eye, right, up, forward, focal,
      offset: [-focal * (minX + maxX) / 2, -focal * (minY + maxY) / 2],
    };
  }

  window.createAirViewFlightRenderer = canvas => {
    const gl = canvas.getContext('webgl2', {alpha: true, antialias: false});
    if (!gl) return null;

    function compile(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(shader));
      }
      return shader;
    }

    const program = gl.createProgram();
    const vertexShader = compile(gl.VERTEX_SHADER, vertex);
    const fragmentShader = compile(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniforms = Object.fromEntries(['eye','right','up','forward','resolution','offset','focal']
      .map(name => [name, gl.getUniformLocation(program, name)]));
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    [3, 3, 4, 4].forEach((size, attribute) => {
      gl.enableVertexAttribArray(attribute);
      gl.vertexAttribPointer(attribute, size, gl.FLOAT, false, stride * 4, attribute * 16);
      gl.vertexAttribDivisor(attribute, 1);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);

    const models = new Map();
    const buckets = new Uint32Array(bucketCount);
    let active, arranged, depths;

    function load(record) {
      if (!models.has(record.src)) {
        const work = fetch(record.src).then(response => {
          if (!response.ok) throw new Error('Reconstruction download failed');
          return response.arrayBuffer();
        }).then(bytes => ({bounds: record.bounds, points: new Float32Array(bytes)}))
          .catch(() => {
            models.delete(record.src);
            return null;
          });
        models.set(record.src, work);
      }
      return models.get(record.src);
    }

    // Stable far-to-near ordering for alpha compositing, in linear time per frame.
    function sort(model, forward) {
      if (active !== model) {
        active = model;
        arranged = new Float32Array(model.points.length);
        depths = new Float32Array(model.points.length / stride);
        gl.bufferData(gl.ARRAY_BUFFER, arranged.byteLength, gl.DYNAMIC_DRAW);
      }
      const points = model.points;
      let low = Infinity, high = -Infinity;
      for (let i = 0, start = 0; i < depths.length; i++, start += stride) {
        const distance = points[start] * forward[0] + points[start + 1] * forward[1] + points[start + 2] * forward[2];
        depths[i] = distance;
        low = Math.min(low, distance);
        high = Math.max(high, distance);
      }
      const factor = (bucketCount - 1) / Math.max(high - low, .001);
      buckets.fill(0);
      for (let i = 0; i < depths.length; i++) {
        const bin = Math.max(0, Math.min(bucketCount - 1, Math.floor((depths[i] - low) * factor)));
        depths[i] = bin;
        buckets[bin]++;
      }
      let position = 0;
      for (let bin = bucketCount - 1; bin >= 0; bin--) {
        const length = buckets[bin];
        buckets[bin] = position;
        position += length;
      }
      for (let i = 0, start = 0; i < depths.length; i++, start += stride) {
        const target = buckets[depths[i]]++ * stride;
        for (let field = 0; field < stride; field++) arranged[target + field] = points[start + field];
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, arranged);
    }

    function draw(model, pose) {
      if (gl.isContextLost()) return false;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      const width = Math.round(canvas.clientWidth * ratio);
      const height = Math.round(canvas.clientHeight * ratio);
      if (!width || !height) return false;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const camera = cameraFor(model.bounds, pose, width, height);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      sort(model, camera.forward);
      gl.viewport(0, 0, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
      for (const vector of ['eye','right','up','forward']) gl.uniform3fv(uniforms[vector], camera[vector]);
      gl.uniform2f(uniforms.resolution, width, height);
      gl.uniform2fv(uniforms.offset, camera.offset);
      gl.uniform1f(uniforms.focal, camera.focal);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, depths.length);
      return true;
    }
    return {load, draw};
  };
})();
