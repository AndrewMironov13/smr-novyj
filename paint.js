import { assetURL, clamp, smooth } from './story.js'

const vertex = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`

const header = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D photo, atlas;
uniform float edge;
out vec4 result;

float wipe(float x) {
  return smoothstep(x - .04, x + .04, edge * 1.08 - .04);
}
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
`

const car = header + `
uniform sampler2D layer1, layer2;
uniform mat3 oldPaint, newPaint;
uniform int oldFinish, newFinish, scene;
uniform vec3 glass;
uniform vec2 fade;
uniform float dirt;

vec3 coat(vec3 base, mat3 paint, int finish, float x, float sh, float sp, float gl) {
  if (finish == 0) return base;
  vec3 q = paint[0];
  if (finish == 1) {
    float s = min(sh * 1.25 / .62, 1.55);
    return q * (.16 + .84 * min(s, 1.)) + max(s - 1., 0.) * (q * .5 + .10)
      + sp * (1. - .35 * dot(q, vec3(1./3.)));
  }
  float s = gl / .40;
  if (finish == 3) {
    float t = clamp(-.05 + .95 * x + .35 * (s - .7), 0., 1.);
    q = mix(mix(q, paint[1], smoothstep(0., .5, t)), paint[2], smoothstep(.5, 1., t));
  }
  return q * min(s, 1.25) * .95 + max(s - 1.25, 0.) * .55 + .012 + (finish == 3 ? sp * .45 : 0.);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, 600. - gl_FragCoord.y);
  ivec2 i = ivec2(p);
  vec3 c = texelFetch(photo, i, 0).rgb;
  float a = texelFetch(atlas, i + ivec2(1000, 600), 0).r;
  if (a > 0.) {
    float sh = texelFetch(atlas, i, 0).r;
    float sp = texelFetch(atlas, i + ivec2(1000, 0), 0).r;
    float gl = texelFetch(atlas, i + ivec2(0, 600), 0).r;
    float x = p.x / 1000.;
    vec3 coated = coat(c, newPaint, newFinish, x, sh, sp, gl);
    if (edge < 1.) coated = mix(coat(c, oldPaint, oldFinish, x, sh, sp, gl), coated, wipe(x));
    c = mix(c, coated, a);
  }
  float mask = texelFetch(atlas, i + ivec2(0, 1200), 0).r;
  float t = p.x > 400. + (p.y - 172.) * 56./90. ? glass.x :
            p.x > 312. - (p.y - 160.) * 16./85. ? glass.y : glass.z;
  vec3 dark = c * t + vec3(.010, .012, .015) * (1. - t);
  float refl = smoothstep(.55, .85, min(c.r, min(c.g, c.b)));
  c = mix(c, mix(dark, c, refl * .8), mask);

  if (scene != 0) {
    vec4 first = texelFetch(layer1, i, 0), second = texelFetch(layer2, i, 0);
    if (scene == 1) {
      vec3 dirty = mix(c, first.rgb, first.a);
      float y = p.y / 600. + (lum(second.rgb) - .75) * .12;
      float soap = smoothstep(y - .06, y + .06, fade.x * 1.24 - .12);
      float rinse = smoothstep(y - .06, y + .06, fade.y * 1.24 - .12);
      c = mix(c, first.rgb, first.a * (1. - soap));
      c = mix(c, second.rgb, second.a * soap * (1. - rinse));
      c = mix(c, dirty, dirt);
    } else {
      c = mix(c, first.rgb, first.a * fade.x);
      c = mix(c, second.rgb, second.a * fade.y);
    }
  }
  result = vec4(c, 1.);
}`

const polish = header + `
uniform ivec2 grades;

float amount(int grade, float l) {
  if (grade == 1) return smoothstep(.10, .30, l) * .75;
  if (grade == 2) return smoothstep(.22, .45, l) * .45;
  return grade == 3 ? 0. : 1.;
}
vec3 polished(int state, vec3 after, vec3 scratches, float l) {
  vec3 c = after + scratches * amount(state % 4, l);
  return state >= 4 ? c * 1.06 + .02 * after : c;
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.x, 600. - gl_FragCoord.y);
  vec3 after = texelFetch(atlas, p, 0).rgb;
  vec3 scratches = max(texelFetch(photo, p, 0).rgb - after, 0.);
  float l = lum(scratches);
  vec3 c = mix(polished(grades.x, after, scratches, l), polished(grades.y, after, scratches, l), wipe(gl_FragCoord.x / 1000.));
  result = vec4(c, 1.);
}`

function program(gl, source) {
  const id = gl.createProgram()
  for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, source]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    gl.attachShader(id, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(id)
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id))
  gl.useProgram(id)
  const u = { id }
  for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(id, i)
    u[name] = gl.getUniformLocation(id, name)
  }
  for (const [i, name] of ['photo', 'atlas', 'layer1', 'layer2'].entries()) {
    if (u[name]) gl.uniform1i(u[name], i)
  }
  return u
}

const layers = { car: ['zony', 'karta'], wash: ['gryaz', 'pena'], glass: ['fary', 'skol'], polish: ['kapot-do', 'kapot-posle'] }
const transmission = { 5: .07, 15: .20, 20: .28, 35: .44, 75: .80 }

function paint(color) {
  const { id, finish, hex } = color
  const rgb = (Array.isArray(hex) ? hex : [hex, hex, hex]).flatMap(h => h.slice(1).match(/../g).map(v => parseInt(v, 16) / 255))
  const mode = finish === 'shift' ? 3 : finish === 'satin' ? 2 : id === 'blue' ? 0 : 1
  return { key: id + finish, mode, rgb }
}

export function createPaint() {
  const surface = document.createElement('canvas')
  surface.width = 1000
  surface.height = 600
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  const pictures = [...document.querySelectorAll('.car')].map(box => ({
    box, pic: box.dataset.pic, canvas: box.querySelector('canvas'), key: ''
  }))
  const textures = new Map(), pending = new Map()
  let gl, body, hood, frame, near = false, failed = false
  let resume, washing = false, started = -Infinity, returned = -Infinity, stopped = 0

  function tween(value, duration, discrete = false) {
    let from = value, to = value, start = -Infinity
    const progress = now => calm.matches ? 1 : smooth(clamp((now - start) / duration))
    const at = now => from + (to - from) * progress(now)
    return {
      set(next, now) {
        if ((next.key ?? next) === (to.key ?? to)) return
        from = discrete ? to : at(now)
        to = next
        start = calm.matches ? -Infinity : now
      },
      at, progress, get from() { return from }, get to() { return to }
    }
  }
  const coat = tween({ key: 'bluegloss', mode: 0, rgb: new Float32Array(9) }, 650, true)
  const panes = ['tint-windshield', 'tint-front', 'tint-rear'].map(id => ({ id, tint: tween(1, 300) }))
  const grade = tween(0, 700, true)
  const lights = tween(1, 500), chip = tween(1, 500)

  function wake() {
    if (!frame && gl && !gl.isContextLost()) frame = requestAnimationFrame(draw)
  }

  function load(name) {
    if (textures.has(name) || pending.has(name)) return
    const task = fetch(assetURL(`/img/work/${name}.webp`)).then(r => r.blob())
      .then(blob => createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      .then(image => {
        if (gl && !gl.isContextLost()) {
          const texture = gl.createTexture()
          gl.bindTexture(gl.TEXTURE_2D, texture)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
          textures.set(name, texture)
          wake()
        }
        image.close()
      }).catch(() => {}).finally(() => pending.delete(name))
    pending.set(name, task)
  }

  function prepare() {
    for (const view of pictures) {
      const { box, pic } = view
      view.open = pic === 'order' ? !box.hidden : near && box.closest('.chapter').classList.contains('open')
      if (!view.open) continue
      for (const img of box.querySelectorAll('[data-src]')) {
        img.setAttribute(img.tagName === 'IMG' ? 'src' : 'href', img.dataset.src)
        delete img.dataset.src
      }
      if (!view.canvas || failed) continue
      if (!gl) {
        gl = surface.getContext('webgl2', { alpha: false, antialias: false, depth: false })
        if (!gl) { failed = true; continue }
        gl.disable(gl.DITHER)
      }
      if (gl.isContextLost()) continue
      if (pic !== 'polish') layers.car.forEach(load)
      layers[pic]?.forEach(load)
      if (pic === 'polish') hood ??= program(gl, polish)
      else body ??= program(gl, car)
    }
    wake()
  }

  surface.addEventListener('webglcontextlost', e => {
    e.preventDefault()
    clearTimeout(resume)
    cancelAnimationFrame(frame)
    frame = 0
    textures.clear()
    body = hood = null
    for (const view of pictures) view.key = ''
  })
  surface.addEventListener('webglcontextrestored', () => { gl = null; prepare() })
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer.disconnect()
    near = true
    prepare()
  }, { rootMargin: Math.ceil(innerHeight * 1.5) + 'px 0px' })
  observer.observe(document.querySelector('#prices'))

  function bind(names) {
    for (const [unit, name] of names.entries()) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, textures.get(name))
    }
  }

  function draw(now) {
    frame = 0
    clearTimeout(resume)
    if (gl.isContextLost()) return
    const edge = coat.progress(now), glass = panes.map(p => p.tint.at(now))
    const common = [coat.to.key, edge, ...glass].join('/')
    const moving = edge < 1 || panes.some(p => p.tint.progress(now) < 1)
    const jobs = new Map()
    for (const view of pictures) {
      if (!view.open || !view.canvas) continue
      const { pic } = view
      let kind = layers[pic] ? pic : 'car', key = common, fade
      if (kind === 'polish') {
        key = [grade.to, grade.progress(now)].join('/')
        if (grade.progress(now) < 1) wake()
      } else {
        if (moving) wake()
        if (kind === 'glass') {
          fade = [lights.at(now), chip.at(now)]
          if (lights.progress(now) < 1 || chip.progress(now) < 1) wake()
        }
        if (kind === 'wash') {
          const elapsed = calm.matches ? (washing ? 1500 : 0) : washing ? now - started : stopped
          const dirt = washing ? 0 : smooth(clamp((now - returned) / 400))
          fade = [clamp(elapsed / 500), clamp((elapsed - 800) / 700), dirt]
          if (washing && elapsed >= 500 && elapsed < 800) resume = setTimeout(wake, 800 - elapsed)
          else if (!calm.matches && (washing ? elapsed < 1500 : dirt < 1)) wake()
        }
        // Чистая машина и восстановленные фары совпадают с общим кадром
        if ((kind === 'wash' && fade[1] === 1 && !fade[2]) || (kind === 'glass' && !fade[0] && !fade[1])) kind = 'car'
        if (kind !== 'car') key += '/' + fade.join('/')
      }
      if (key === view.key || !layers[kind].every(name => textures.has(name))) continue
      if (kind !== 'polish' && !layers.car.every(name => textures.has(name))) continue
      if (!jobs.has(kind)) jobs.set(kind, { key, fade, views: [] })
      jobs.get(kind).views.push(view)
    }
    // Для бронеплёнки, оклейки, тонировки и заявки хватает одного прохода
    for (const [kind, { key, fade, views }] of jobs) {
      if (kind === 'polish') {
        gl.useProgram(hood.id)
        bind(layers.polish)
        gl.uniform2i(hood.grades, grade.from, grade.to)
        gl.uniform1f(hood.edge, grade.progress(now))
      } else {
        gl.useProgram(body.id)
        bind([...layers.car, ...layers[kind]])
        gl.uniform1i(body.oldFinish, coat.from.mode)
        gl.uniform1i(body.newFinish, coat.to.mode)
        gl.uniformMatrix3fv(body.oldPaint, false, coat.from.rgb)
        gl.uniformMatrix3fv(body.newPaint, false, coat.to.rgb)
        gl.uniform1f(body.edge, edge)
        gl.uniform3fv(body.glass, glass)
        gl.uniform1i(body.scene, kind === 'wash' ? 1 : kind === 'glass' ? 2 : 0)
        if (kind !== 'car') gl.uniform2f(body.fade, fade[0], fade[1])
        gl.uniform1f(body.dirt, fade?.[2] ?? 0)
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      for (const view of views) {
        view.ctx ??= view.canvas.getContext('2d', { alpha: false })
        view.ctx.drawImage(surface, 60, 50, 880, 530, 0, 0, 880, 530)
        view.key = key
      }
    }
  }

  function update(color, level, lit) {
    const now = performance.now()
    coat.set(paint(color), now)
    for (const { id, tint } of panes) tint.set(lit.has(id) ? transmission[level] : 1, now)
    const polish = lit.has('polish-3') ? 3 : lit.has('polish-2') ? 2 : +(lit.has('polish-1') || lit.has('polish'))
    // Два младших бита — степень полировки, третий — керамика. У них общий переход
    grade.set(polish + (lit.has('ceramic') ? 4 : 0), now)
    lights.set(+!lit.has('headlights'), now)
    chip.set(+!lit.has('chip-glass'), now)
    const clean = lit.has('wash') || lit.has('body-clean')
    if (clean !== washing) {
      washing = clean
      if (clean) started = calm.matches ? -Infinity : now
      else { stopped = Math.min(now - started, 1500); returned = calm.matches ? -Infinity : now }
    }
    prepare()
  }
  calm.addEventListener('change', wake)
  return { update, prepare }
}
