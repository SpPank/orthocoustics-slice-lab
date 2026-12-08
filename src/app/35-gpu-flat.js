// src/app/35-gpu-flat.js: the 2-D views' meshes drawn by the GPU. A view hands it 3-D meshes (the 3-D view's own:
// {t: points with their normals, l: edge lines}) and the side it is seen from; each mesh goes to the GPU once and stays
// there while it is in use, so a redraw (pan, zoom, a drag, a hover) only sets where the camera is and draws. The
// picture is made on one hidden canvas and copied into the view's own 2-D canvas at the point in its drawing where
// it belongs, under the lines, labels and handles drawn after it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: a view can be drawn at start-up, before this part has run)
var GF_I4 = null, // (made on first use: a view can be drawn at start-up, before this part has run)
  gfGL = null, // { gl, canvas, prog, loc } once made; false: no WebGL here
  gfBufs = null; // mesh -> { tb, tn, lb, ln, used }: what is on the GPU
function gfInit() {
  if (gfGL !== null) return gfGL;
  try {
    const canvas = document.createElement('canvas'),
      gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true, depth: true });
    if (!gl) return (gfGL = false);
    const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      },
      prog = gl.createProgram();
    // (a mesh point to the screen: across and up as the side it is seen from has them, moved by uOff (a drag), into
    // the 2-D canvas's pixels by uS; nearer the viewer (larger along uD) in front)
    gl.attachShader(
      prog,
      sh(
        gl.VERTEX_SHADER,
        'attribute vec3 aP0; uniform mat4 uM; uniform vec3 uU; uniform vec3 uV; uniform vec3 uD; uniform vec2 uOff; uniform mat3 uS; ' +
          'uniform vec2 uWH; uniform vec2 uDR; void main() { vec3 aP = (uM * vec4(aP0, 1.0)).xyz; vec2 w = vec2(dot(uU, aP), dot(uV, aP)) + uOff; ' +
          'vec3 s = uS * vec3(w, 1.0); float z = 1.0 - 2.0 * (dot(uD, aP) - uDR.x) / max(uDR.y - uDR.x, 0.001); ' +
          'gl_Position = vec4(s.x / uWH.x * 2.0 - 1.0, 1.0 - s.y / uWH.y * 2.0, clamp(z, -1.0, 1.0) * 0.999, 1.0); }',
      ),
    );
    gl.attachShader(
      prog,
      sh(
        gl.FRAGMENT_SHADER,
        'precision mediump float; uniform vec4 uC; void main() { gl_FragColor = vec4(uC.rgb * uC.a, uC.a); }',
      ),
    );
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const loc = { aP: gl.getAttribLocation(prog, 'aP0') };
    for (const u of ['uM', 'uU', 'uV', 'uD', 'uOff', 'uS', 'uWH', 'uDR', 'uC']) loc[u] = gl.getUniformLocation(prog, u);
    gfBufs = new Map();
    return (gfGL = { gl, canvas, prog, loc });
  } catch (e) {
    console.warn('GPU 2-D views', e);
    return (gfGL = false);
  }
}
/** a mesh's buffers on the GPU (made the first time it is drawn) */
function gfBuf(G, m) {
  let b = gfBufs.get(m);
  if (b) return b;
  const gl = G.gl,
    t = m.t || [],
    l = m.l || [],
    tp = new Float32Array((t.length / 6) * 3);
  for (let i = 0, j = 0; i < t.length; i += 6, j += 3) {
    tp[j] = t[i];
    tp[j + 1] = t[i + 1];
    tp[j + 2] = t[i + 2];
  }
  b = { tb: gl.createBuffer(), tn: tp.length / 3, lb: gl.createBuffer(), ln: l.length / 3 };
  gl.bindBuffer(gl.ARRAY_BUFFER, b.tb);
  gl.bufferData(gl.ARRAY_BUFFER, tp, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, b.lb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(l), gl.STATIC_DRAW);
  gfBufs.set(m, b);
  return b;
}
/** draw items into the current 2-D canvas (ctx, cv, view): items [{mesh, color [r, g, b], edge, alpha, off: [du, dv]
 *  (moved by a drag, in view units)}]; ax: {U, V, D} the side seen from (each a mesh point's factors: across, up and
 *  toward the viewer); dr: [near, far] along D of everything drawn. Faces: solid ones first (the nearest in front),
 *  then see-through ones; every edge line last, over them all, as the 2-D views have always shown them. Returns false
 *  when there is no WebGL (nothing drawn) */
function gfDraw(items, ax, dr) {
  const G = gfInit();
  if (!G) return false;
  const gl = G.gl,
    L = G.loc,
    W = cv.width,
    H = cv.height;
  if (!W || !H) return true;
  // (one canvas for every view: as big as the biggest, each view's picture made in its top-left corner)
  if (G.canvas.width < W || G.canvas.height < H) {
    G.canvas.width = Math.max(G.canvas.width, W);
    G.canvas.height = Math.max(G.canvas.height, H);
  }
  const CH = G.canvas.height,
    tf = ctx.getTransform(),
    k = view.k,
    mx = MX();
  gl.viewport(0, CH - H, W, H);
  gl.disable(gl.SCISSOR_TEST);
  gl.clearColor(0, 0, 0, 0);
  gl.clearDepth(1);
  gl.depthMask(true);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.useProgram(G.prog);
  gl.uniform3fv(L.uU, ax.U);
  gl.uniform3fv(L.uV, ax.V);
  gl.uniform3fv(L.uD, ax.D);
  gl.uniform2f(L.uWH, W, H);
  gl.uniform2f(L.uDR, dr[0], dr[1]);
  // (view units to the canvas's pixels: w2s, then the canvas's own transform)
  gl.uniformMatrix3fv(
    L.uS,
    false,
    new Float32Array([
      tf.a * mx * k,
      tf.b * mx * k,
      0,
      -tf.c * k,
      -tf.d * k,
      0,
      tf.a * view.tx + tf.c * view.ty + tf.e,
      tf.b * view.tx + tf.d * view.ty + tf.f,
      1,
    ]),
  );
  gl.enableVertexAttribArray(L.aP);
  const used = new Set(),
    draw = (it, lines, a, col) => {
      const b = gfBuf(G, it.mesh);
      used.add(it.mesh);
      const n = lines ? b.ln : b.tn;
      if (!n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, lines ? b.lb : b.tb);
      gl.vertexAttribPointer(L.aP, 3, gl.FLOAT, false, 12, 0);
      gl.uniform2f(L.uOff, it.off ? it.off[0] : 0, it.off ? it.off[1] : 0);
      gl.uniformMatrix4fv(
        L.uM,
        false,
        it.model || (GF_I4 = GF_I4 || new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])),
      ); // (a body moved by the physics: as it is this frame)
      gl.uniform4f(L.uC, col[0], col[1], col[2], a);
      gl.drawArrays(lines ? gl.LINES : gl.TRIANGLES, 0, n);
    },
    aOf = (it) => (it.alpha == null ? 1 : it.alpha);
  // solid faces, the nearest in front (pushed back a little, so an edge on a face isn't hidden by it)
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.BLEND);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(1, 1);
  for (const it of items) if (aOf(it) >= 1) draw(it, false, 1, it.color);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  // see-through faces over them (ghosted side panels, a copy waiting for OK)
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  for (const it of items) if (aOf(it) < 1) draw(it, false, aOf(it), it.color);
  // every edge, over everything
  gl.disable(gl.DEPTH_TEST);
  for (const it of items) draw(it, true, Math.min(1, 0.3 + aOf(it) * 0.6), it.edge || it.color);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  // (meshes no longer drawn by any view leave the GPU: kept only while a view of the last draws uses them)
  gfSweep(used);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(G.canvas, 0, 0, W, H, 0, 0, W, H);
  ctx.restore();
  return true;
}
/** (a mesh is dropped from the GPU once no view has drawn it in the last few draws) */
var gfDraws = 0;
function gfSweep(used) {
  gfDraws++;
  for (const m of used) gfBufs.get(m).used = gfDraws;
  if (gfDraws % 16) return;
  const gl = gfGL.gl;
  for (const [m, b] of gfBufs)
    if (gfDraws - (b.used || 0) > 32) {
      gl.deleteBuffer(b.tb);
      gl.deleteBuffer(b.lb);
      gfBufs.delete(m);
    }
}
