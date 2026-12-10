import { useEffect, useRef } from 'react';
import { useStore } from '../store';

/* Silk: flowing fabric-like light in the theme's three colours, blended into black.
   A tiny WebGL fragment shader (domain-warped noise → soft folds with a sheen).
   Renders at reduced resolution as one still frame: the background never moves. */

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;

const FRAG = `
precision mediump float;
uniform vec2 res; uniform float t; uniform vec3 c1; uniform vec3 c2; uniform vec3 c3; uniform float glow; uniform float light;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h(i),h(i+vec2(1,0)),u.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),u.x), u.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<3;i++){ v+=a*n(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / res;
  vec2 p = vec2(uv.x * res.x / res.y, uv.y);
  float T = t * .045;
  vec2 q = vec2(fbm(p*.75 + vec2(0., T)), fbm(p*.75 + vec2(5.2, -T)));
  float r = fbm(p*.8 + 1.6*q + vec2(T*1.4, -T));
  // Silk folds: a slow sine field bent by the warp.
  float fold = sin((p.x*1.6 - p.y*1.1 + r*3.2) * 2.4 + T*5.);
  float band = smoothstep(-.2, 1., fold);
  float sheen = pow(max(fold, 0.), 10.) * .9;
  float depth = smoothstep(0., 1., r);
  float b2 = clamp(band*(.55+depth), 0., 1.);
  vec3 col = mix(c3, c2*1.25, b2);
  col = mix(col, c1, smoothstep(.55, 1., b2 + sheen*.8));
  col += sheen * mix(c1, vec3(1.), .55) * .9;
  col = min(col, vec3(.9));
  // Blend into black: light lives in the upper part and melts away downward.
  float fade = smoothstep(.15, .7, uv.y);
  float side = .65 + .35*smoothstep(1.4, .1, distance(uv, vec2(.8, 1.)));
  float a = mix(fade, 1., light) * side * glow;
  vec3 base = mix(vec3(0.), vec3(.95,.96,.98), light);
  gl_FragColor = vec4(mix(base, col, clamp(a, 0., 1.)), 1.);
}`;

const FALLBACK = 'radial-gradient(120% 70% at 85% 0%, color-mix(in srgb, var(--g2) 80%, transparent), transparent 62%), radial-gradient(70% 45% at 25% 0%, color-mix(in srgb, var(--g1) 55%, transparent), transparent 60%), var(--canvas)';

const hex = (h: string) => { const v = parseInt(h.replace('#', ''), 16); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };

export function Silk({ intensity = 1, className, style }: { intensity?: number; className?: string; style?: React.CSSProperties }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const g = useStore((s) => s.settings.gradient);
  const motion = useStore((s) => s.settings.motion);
  const appearance = useStore((s) => s.settings.appearance);
  const live = useRef({ intensity, stops: g.stops, light: 0 });
  const repaint = useRef<null | (() => void)>(null);
  live.current.intensity = intensity;
  live.current.stops = g.stops;
  live.current.light = document.documentElement.dataset.theme === 'light' ? 1 : 0;

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const gl = cv.getContext('webgl', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
    if (!gl || gl.isContextLost()) { cv.style.background = FALLBACK; return; }
    cv.style.background = '';
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const uRes = U('res'), uT = U('t'), u1 = U('c1'), u2 = U('c2'), u3 = U('c3'), uGlow = U('glow'), uLight = U('light');

    const scale = 0.5; // half resolution: the image is soft anyway
    const resize = () => {
      const w = Math.max(1, Math.round(cv.clientWidth * scale)), h = Math.max(1, Math.round(cv.clientHeight * scale));
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
    };
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    resize();

    // The background is a still image: one frame, redrawn only when the colours, screen or size change.
    let raf = 0;
    const paint = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const [a, b, c] = live.current.stops.map(hex);
        gl.uniform2f(uRes, cv.width, cv.height);
        gl.uniform1f(uT, 40);
        gl.uniform3fv(u1, a); gl.uniform3fv(u2, b); gl.uniform3fv(u3, c);
        gl.uniform1f(uGlow, live.current.intensity);
        gl.uniform1f(uLight, live.current.light);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
    };
    repaint.current = paint;
    const ro2 = new ResizeObserver(paint);
    ro2.observe(cv);
    paint();
    const draw = paint;
    const vis = () => { if (document.visibilityState === 'visible') draw(); };
    document.addEventListener('visibilitychange', vis);
    // If the GPU drops the context, fall back to a CSS gradient instead of a blank canvas.
    const lost = (e: Event) => { e.preventDefault(); cancelAnimationFrame(raf); cv.style.background = FALLBACK; };
    cv.addEventListener('webglcontextlost', lost);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); ro2.disconnect(); repaint.current = null; document.removeEventListener('visibilitychange', vis); cv.removeEventListener('webglcontextlost', lost); gl.deleteProgram(prog); gl.deleteBuffer(buf); };
  }, [motion, appearance, g.id]);

  useEffect(() => { repaint.current?.(); }, [intensity, g.stops]);

  return <canvas ref={ref} aria-hidden className={className} style={{ width: '100%', height: '100%', display: 'block', ...style }} />;
}
