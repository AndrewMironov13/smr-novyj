// Холст фильма. Все кадры, свет, смена цвета и ролики рисует видеокарта на одном холсте.
// Обычные картинки и 2D-холсты Safari перерисовывает в главном потоке, отсюда были рывки.
// Карта света (tools/light.py): для каждой точки бокса записано, сколько ей даёт каждая лампа.
import { smooth } from './story.js'

const lampTimes = [[0, .4], [.06, .4], [.12, .4], [.18, .4], [.24, .4], [.26, .52], [.36, .54], [.46, .54]]
const swell = x => { x = Math.min(1, Math.max(0, x)); return x * x * x * (x * (6 * x - 15) + 10) }
const BUFFER = 1_800_000, SLOTS = 8

const vertex = `#version 300 es
in vec2 p;uniform vec4 box;uniform vec2 side;out vec2 v;
void main(){vec2 q=(p*vec2(1,-1)+1.)*.5;v=vec2(q.x*(1.+2.*side.x)-side.x,q.y);
vec2 at=vec2((box.x+q.x*box.z+side.y)/(1.+2.*side.y),box.y+q.y*box.w);gl_Position=vec4(at.x*2.-1.,1.-at.y*2.,0,1);}`
// Низ кадра уходит в фон, поля широкого экрана продолжают крайний столбец
const finish = `
vec3 ground(vec3 c,float from){return mix(c,vec3(.0118,.0157,.0275),from<1.?smoothstep(0.,1.,(v.y-from)/(.99-from)):0.);}
vec3 wings(vec3 c){float far=side.x>0.?max(-v.x,v.x-1.)/side.x:0.;return mix(c,vec3(.0118,.0157,.0275),clamp(far,0.,1.)*.467);}`
const still = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform vec2 side;uniform sampler2D a,b,map;
uniform sampler2D as,bs;uniform vec2 sharp;uniform int mode;uniform float t,w[8];uniform vec3 zoom,zoomB;uniform vec2 slant,fade;${finish}
vec3 first(vec2 u){vec3 c=texture(a,u).rgb;return sharp.x<1.?mix(texture(as,u).rgb,c,sharp.x):c;}
vec3 second(vec2 u){vec3 c=texture(b,u).rgb;return sharp.y<1.?mix(texture(bs,u).rgb,c,sharp.y):c;}
void main(){
  vec2 u=(v-zoom.yz)/zoom.x+zoom.yz;vec3 c=ground(first(u),fade.x);
  if(mode==1)c=mix(c,ground(second((v-zoomB.yz)/zoomB.x+zoomB.yz),fade.y),t);
  if(mode==2){float edge=slant.x+slant.y*(1.-2.*v.y),s=fwidth(v.x-edge);c=mix(c,ground(second(v),fade.y),smoothstep(-s,s,edge-v.x));}
  if(mode==3){
    vec2 m=vec2(clamp(v.x,0.,1.),clamp(v.y,.004,.996)/3.);
    vec3 x=texture(map,m).rgb,y=texture(map,m+vec2(0,1./3.)).rgb,z=texture(map,m+vec2(0,2./3.)).rgb;
    float on=dot(x,vec3(w[0],w[1],w[2]))+dot(y,vec3(w[3],w[4],w[5]))+dot(z.rg,vec2(w[6],w[7]));
    on=clamp(on/max(dot(x,vec3(1))+dot(y,vec3(1))+z.r+z.g,.01),0.,1.);
    vec3 d=pow(first(v),vec3(2.2)),l=pow(second(v),vec3(2.2));
    c=ground(pow(mix(d,l,on),vec3(1./2.2)),fade.x);}
  o=vec4(wings(c),1);}`
const video = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform vec2 side;uniform sampler2D y0,u0,v0,y1,u1,v1;
uniform float t,alpha,from;uniform vec4 kind;uniform vec3 gain;${finish}
vec3 read(sampler2D ys,sampler2D us,sampler2D vs,float full,float form){
  if(form>1.5)return texture(ys,v).rgb;
  float y=texture(ys,v).r;vec2 q=(form>.5?texture(us,v).rg:vec2(texture(us,v).r,texture(vs,v).r))-.50196;float u=q.x,w=q.y;
  if(full<.5){y=(y-.062745)*1.16438;u*=1.13839;w*=1.13839;}
  return clamp(vec3(y+1.5748*w,y-.18732*u-.46812*w,y+1.8556*u),0.,1.);}
void main(){vec3 c=read(y0,u0,v0,kind.x,kind.y);if(t>0.)c=mix(c,read(y1,u1,v1,kind.z,kind.w),t);
  o=vec4(wings(ground(min(c*gain,1.),from))*alpha,alpha);}`
const sprite = `#version 300 es
precision mediump float;in vec2 v;out vec4 o;uniform sampler2D a;uniform float alpha;void main(){o=texture(a,v)*alpha;}`

// Накладка: картинка поверх фильма. edge.y > 0: проступает волной по карте, иначе карта просто маска
const layer = `#version 300 es
precision highp float;in vec2 v;out vec4 o;uniform sampler2D a,map;uniform float alpha;uniform vec2 edge;
void main(){float m=texture(map,v).r,k=edge.y>0.?smoothstep(0.,1.,(edge.x-m)*edge.y)*smoothstep(0.,.03,v.y):m;
k*=alpha;o=vec4(texture(a,v).rgb*k,k);}`

export function createStage(canvas, { lost }) {
  let gl, programs, buffers, turn = 0, blank, extension = 0, drawn = '', stamp = 0, size = [0, 0]
  const pictures = new Map(), minis = new Map(), queue = [], slots = []
  let sharpening = false, fresh = false

  function program(source, names) {
    const id = gl.createProgram()
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, source]]) {
      const shader = gl.createShader(type)
      gl.shaderSource(shader, text)
      gl.compileShader(shader)
      gl.attachShader(id, shader)
    }
    gl.bindAttribLocation(id, 0, 'p')
    gl.linkProgram(id)
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(id) || 'шейдер')
    gl.useProgram(id)
    const at = {}
    for (const name of ['box', 'side', ...names]) at[name] = gl.getUniformLocation(id, name)
    return { id, at }
  }

  function setup() {
    gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance', failIfMajorPerformanceCaveat: true })
    if (!gl) return false
    programs = {
      still: program(still, ['a', 'b', 'map', 'as', 'bs', 'sharp', 'mode', 't', 'w', 'zoom', 'zoomB', 'slant', 'fade']),
      video: program(video, ['y0', 'u0', 'v0', 'y1', 'u1', 'v1', 't', 'alpha', 'from', 'kind', 'gain']),
      sprite: program(sprite, ['a', 'alpha']),
      layer: program(layer, ['a', 'map', 'alpha', 'edge'])
    }
    gl.useProgram(programs.layer.id)
    gl.uniform1i(programs.layer.at.a, 0)
    gl.uniform1i(programs.layer.at.map, 1)
    gl.useProgram(programs.still.id)
    for (const [i, name] of ['a', 'b', 'map', 'as', 'bs'].entries()) gl.uniform1i(programs.still.at[name], i)
    gl.useProgram(programs.video.id)
    for (const [i, name] of ['y0', 'u0', 'v0', 'y1', 'u1', 'v1'].entries()) gl.uniform1i(programs.video.at[name], i)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    buffers = Array.from({ length: 6 }, () => {
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffer)
      gl.bufferData(gl.PIXEL_UNPACK_BUFFER, BUFFER, gl.STREAM_DRAW)
      return buffer
    })
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
    blank = texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    return true
  }

  function texture(format, w, h) {
    const id = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, id)
    for (const [key, value] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, key, value)
    if (format) gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h)
    return id
  }

  // Байты едут через буфер видеокарты: главный поток их не ждёт (0 мс вместо 12 в Safari)
  function send(bytes) {
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, buffers[turn = (turn + 1) % buffers.length])
    gl.bufferSubData(gl.PIXEL_UNPACK_BUFFER, 0, bytes)
  }

  function bind(unit, id) {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, id || blank)
  }

  function slotFor(frame, keep) {
    let slot = slots.find(item => item.frame === frame.uid)
    if (slot) { slot.used = ++stamp; return slot }
    const { w, h, bytes, bitmap } = frame
    const form = bitmap ? 2 : frame.pairs ? 1 : 0, cw = (w + 1) >> 1, ch = (h + 1) >> 1
    const same = slots.filter(item => item.w === w && item.h === h && item.form === form)
    if (same.length < SLOTS) {
      slot = { w, h, form }
      slot.planes = bitmap ? [texture(gl.RGBA8, w, h)]
        : frame.pairs ? [texture(gl.R8, w, h), texture(gl.RG8, cw, ch)]
          : [texture(gl.R8, w, h), texture(gl.R8, cw, ch), texture(gl.R8, cw, ch)]
      slots.push(slot)
    } else slot = same.filter(item => item !== keep).sort((a, b) => a.used - b.used)[0]
    if (bitmap) {
      bind(0, slot.planes[0])
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bitmap)
    } else {
      send(bytes)
      const parts = [[w, h, 0], [cw, ch, w * h], [cw, ch, w * h + cw * ch]]
      slot.planes.forEach((plane, i) => {
        bind(0, plane)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, parts[i][0], parts[i][1], i && frame.pairs ? gl.RG : gl.RED, gl.UNSIGNED_BYTE, parts[i][2])
      })
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
    }
    slot.frame = frame.uid
    slot.full = frame.full
    slot.used = ++stamp
    return slot
  }

  function use({ id, at }, box = [0, 0, 1, 1], whole = true) {
    gl.useProgram(id)
    gl.uniform4f(at.box, ...(whole ? [-extension, 0, 1 + 2 * extension, 1] : box))
    gl.uniform2f(at.side, whole ? extension : 0, extension)
  }

  function forget() {
    pictures.clear()
    minis.clear()
    queue.length = slots.length = 0
    drawn = ''
  }

  function begin() {
    try {
      if (setup()) {
        // Первый проход каждой программы собирается дольше обычного, делаем его до показа
        canvas.width = canvas.height = 2
        for (const item of Object.values(programs)) { use(item); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
        gl.enable(gl.BLEND)
        for (const item of Object.values(programs)) { use(item); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4) }
        gl.disable(gl.BLEND)
        if (size[0]) { canvas.width = size[0]; canvas.height = size[1] }
        return true
      }
    } catch (error) { console.warn('Видеокарта недоступна, рисую без неё', error) }
    gl = null
    return false
  }

  if (!begin()) return createFlatStage(canvas)
  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault()
    gl = null
    forget()
    lost()
  })
  canvas.addEventListener('webglcontextrestored', () => { if (begin()) lost() })

  // Крупный кадр, а пока он едет, маленькая копия. Подмена проступает за 0,2 с
  function look(key, now) {
    const full = pictures.get(key), mini = minis.get(key)
    if (!full?.ready) {
      if (!mini?.ready) return null
      mini.seen = now
      return { full: mini.id, mini: null, sharp: 1 }
    }
    if (!full.shown) full.shown = mini?.seen > now - 200 ? now : 1
    const sharp = full.shown === 1 ? 1 : Math.min(1, (now - full.shown) / 200)
    if (sharp < 1) sharpening = true
    else full.shown = 1
    return { full: full.id, mini: mini?.id, sharp: mini?.ready ? sharp : 1 }
  }

  return {
    video: true,
    get sharpening() { return sharpening },
    // Холст только что перерисован, его можно копировать
    get fresh() { return fresh },
    get alive() { return Boolean(gl) },
    resize(w, h, wide = 0) {
      if (!gl) return
      extension = wide
      const next = [Math.round(w * (1 + 2 * wide)), h]
      if (canvas.width === next[0] && canvas.height === next[1]) return
      size = next
      ;[canvas.width, canvas.height] = next
      drawn = ''
    },
    // Картинка занимает 8 МБ, поэтому уезжает полосами в нескольких обновлениях экрана
    store(key, item, small = false) {
      if (!gl) return
      this.drop(key, small)
      const picture = { id: texture(gl.RGBA8, item.w, item.h), w: item.w, h: item.h, ready: false }
      ;(small ? minis : pictures).set(key, picture)
      if (item.bytes) queue[small ? 'unshift' : 'push']({ key, picture, item, y: 0 })
      else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, item.w, item.h, gl.RGBA, gl.UNSIGNED_BYTE, item.image)
        item.image.close?.()
        picture.ready = true
      }
    },
    // near: кадры сцены, которая сейчас на экране, едут первыми
    pump(calm = false, near = []) {
      if (!gl || !queue.length) return false
      if (queue[0].item.w > 480 && !near.includes(queue[0].key)) {
        const at = queue.findIndex(job => near.includes(job.key))
        if (at > 0) queue.unshift(...queue.splice(at, 1))
      }
      const from = performance.now()
      // Пока ничего не движется, можно отдать за раз побольше
      const most = calm ? 12 : 3, time = calm ? 7 : 2.5
      for (let n = 0; n < most && queue.length && performance.now() - from < time; n++) {
        const job = queue[0], { bytes, w, h } = job.item
        const rows = Math.min(h - job.y, Math.floor(1_000_000 / (w * 4)))
        send(bytes.subarray(job.y * w * 4, (job.y + rows) * w * 4))
        bind(0, job.picture.id)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, job.y, w, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0)
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null)
        job.y += rows
        if (job.y >= h) { job.picture.ready = true; queue.shift() }
      }
      return true
    },
    has: (key, small = false) => Boolean(pictures.get(key)?.ready || small && minis.get(key)?.ready),
    drop(key, small = false) {
      const list = small ? minis : pictures, picture = list.get(key)
      if (!picture) return
      list.delete(key)
      const at = queue.findIndex(job => job.picture === picture)
      if (at >= 0) queue.splice(at, 1)
      gl?.deleteTexture(picture.id)
    },
    // true, если на холсте сейчас именно этот кадр
    draw(view) {
      if (!gl) return false
      const { a, b, clip } = view
      const mark = JSON.stringify(view, (key, value) => key === 'bytes' || key === 'bitmap' ? undefined : value) + extension
        + [a, b, 'map', ...(view.glows || []).map(glow => glow.key)].map(key => pictures.get(key)?.id && this.has(key) ? 1 : 0)
      fresh = false
      if (mark === drawn && !sharpening) return true
      sharpening = false
      const now = performance.now(), whole = clip?.alpha === 1
      const first = whole ? null : look(a, now), second = whole || !b ? null : look(b, now), map = pictures.get('map')
      if (!first && !whole) return false
      let near, far
      if (clip) {
        near = slotFor(clip.a)
        far = clip.b && clip.mix ? slotFor(clip.b, near) : null
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      if (first) {
        const { at } = programs.still
        use(programs.still)
        bind(0, first.full)
        bind(1, second?.full)
        bind(3, first.mini)
        bind(4, second?.mini)
        gl.uniform2f(at.sharp, first.sharp, second?.sharp ?? 1)
        const lamps = view.mode === 'light' && map?.ready
        bind(2, lamps ? map.id : null)
        gl.uniform1i(at.mode, !second || !view.mode ? 0 : view.mode === 'slide' ? 2 : lamps ? 3 : 1)
        gl.uniform1f(at.t, view.mode === 'light' ? smooth(view.t) : view.t || 0)
        if (lamps) gl.uniform1fv(at.w, lampTimes.map(([start, length]) => swell((view.t - start) / length)))
        gl.uniform3f(at.zoom, ...(view.zoom || [1, .5, .5]))
        gl.uniform3f(at.zoomB, ...(view.zoomB || [1, .5, .5]))
        gl.uniform2f(at.slant, ...(view.slant || [0, 0]))
        gl.uniform2f(at.fade, ...view.fade)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      if (clip) {
        const { at } = programs.video
        use(programs.video)
        near.planes.forEach((plane, i) => bind(i, plane))
        if (far) far.planes.forEach((plane, i) => bind(3 + i, plane))
        gl.uniform1f(at.t, far ? clip.mix : 0)
        gl.uniform1f(at.alpha, clip.alpha)
        gl.uniform1f(at.from, clip.fade)
        gl.uniform3f(at.gain, ...(clip.gain || [1, 1, 1]))
        gl.uniform4f(at.kind, near.full || 0, near.form, far?.full || 0, far?.form || 0)
        if (clip.alpha < 1) gl.enable(gl.BLEND)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.disable(gl.BLEND)
      }
      for (const { key, alpha, box } of view.glows || []) {
        const glow = pictures.get(key)
        if (!glow?.ready || alpha <= 0) continue
        use(programs.sprite, box, false)
        bind(0, glow.id)
        gl.uniform1f(programs.sprite.at.alpha, alpha)
        gl.enable(gl.BLEND)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.disable(gl.BLEND)
      }
      for (const { key, map, box, alpha, edge } of view.layers || []) {
        const picture = pictures.get(key), shape = pictures.get(map)
        if (!picture?.ready || !shape?.ready || alpha <= 0) continue
        const { at } = programs.layer
        use(programs.layer, box, false)
        bind(0, picture.id)
        bind(1, shape.id)
        gl.uniform1f(at.alpha, alpha)
        gl.uniform2f(at.edge, ...(edge || [0, 0]))
        gl.enable(gl.BLEND)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        gl.disable(gl.BLEND)
      }
      drawn = mark
      fresh = true
      return true
    }
  }
}

// Без WebGL 2 остаются неподвижные кадры с растворением и шторкой, без роликов
function createFlatStage(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false }), pictures = new Map(), minis = new Map()
  let drawn = ''
  return {
    video: false,
    alive: Boolean(ctx),
    resize(w, h) { if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; drawn = '' } },
    store(key, item, small) {
      if (!item.bytes) { pictures.set(key, item.image); return }
      const node = document.createElement('canvas')
      node.width = item.w
      node.height = item.h
      node.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(item.bytes.buffer), item.w, item.h), 0, 0)
      ;(small ? minis : pictures).set(key, node)
    },
    pump: () => false,
    has: (key, small) => pictures.has(key) || small && minis.has(key),
    drop: (key, small) => (small ? minis : pictures).delete(key),
    draw(view) {
      const mark = JSON.stringify(view) + pictures.has(view.a) + pictures.has(view.b), { width: w, height: h } = canvas
      const a = pictures.get(view.a) || minis.get(view.a), b = pictures.get(view.b) || minis.get(view.b)
      if (!a) return false
      if (mark === drawn) return true
      const [scale, x, y] = view.zoom || [1, .5, .5]
      ctx.globalAlpha = 1
      ctx.drawImage(a, x * w * (1 - scale), y * h * (1 - scale), w * scale, h * scale)
      if (b && view.mode) {
        ctx.save()
        if (view.mode === 'slide') {
          const [edge, lean] = view.slant
          ctx.beginPath()
          for (const [px, py] of [[0, 0], [edge + lean, 0], [edge - lean, 1], [0, 1]]) ctx.lineTo(px * w, py * h)
          ctx.clip()
        } else ctx.globalAlpha = smooth(view.t)
        const [zoom, bx, by] = view.zoomB || [1, .5, .5]
        ctx.drawImage(b, bx * w * (1 - zoom), by * h * (1 - zoom), w * zoom, h * zoom)
        ctx.restore()
      }
      for (const { key, alpha, box } of view.glows || []) {
        if (!pictures.has(key) || alpha <= 0) continue
        ctx.globalAlpha = alpha
        ctx.drawImage(pictures.get(key), box[0] * w, box[1] * h, box[2] * w, box[3] * h)
      }
      ctx.globalAlpha = 1
      if (view.fade[0] < 1) {
        const ground = ctx.createLinearGradient(0, view.fade[0] * h, 0, .99 * h)
        ground.addColorStop(0, '#03040700')
        ground.addColorStop(1, '#030407')
        ctx.fillStyle = ground
        ctx.fillRect(0, 0, w, h)
      }
      drawn = mark
      return true
    }
  }
}
