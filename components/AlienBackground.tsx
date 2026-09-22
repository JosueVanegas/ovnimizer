"use client";

import { useEffect, useRef } from "react";

type Star = {
  x: number;
  y: number;
  z: number; // depth 0..1 (1 = closest)
  r: number;
  phase: number;
  speed: number;
  hue: "white" | "green" | "cyan";
};

type Meteor = { x: number; y: number; vx: number; vy: number; life: number };

type Mote = { x: number; y: number; vy: number; r: number; a: number };

type UfoPhase = "idle" | "enter" | "beam" | "exit";

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeIn = (t: number) => t * t * t;

/** Cow silhouette, drawn centered on (0,0), ~ 70 x 44 units, facing right. */
function cowPath(ctx: CanvasRenderingContext2D) {
  ctx.beginPath();
  // body (slight dip in the back, belly curve)
  ctx.moveTo(-26, -8);
  ctx.bezierCurveTo(-24, -14, -14, -13, -4, -12);
  ctx.bezierCurveTo(6, -11, 12, -14, 17, -12);
  // neck up to the head
  ctx.bezierCurveTo(20, -11, 22, -14, 25, -15);
  // forehead + long face sloping down to the muzzle
  ctx.bezierCurveTo(29, -16, 31, -14, 33, -10);
  ctx.bezierCurveTo(35, -6, 38, -2, 38, 1);
  ctx.bezierCurveTo(38, 4, 35, 5, 33, 4);
  // jaw + dewlap
  ctx.bezierCurveTo(29, 2, 26, 0, 23, 2);
  ctx.bezierCurveTo(21, 4, 19, 6, 17, 7);
  // belly
  ctx.bezierCurveTo(10, 10, -6, 10, -16, 8);
  ctx.bezierCurveTo(-24, 7, -28, 2, -26, -8);
  ctx.closePath();
  // ear (sticks out backwards)
  ctx.moveTo(25, -12);
  ctx.bezierCurveTo(21, -15, 17, -14, 17, -12);
  ctx.bezierCurveTo(19, -10, 23, -10, 26, -10);
  ctx.closePath();
  // horn
  ctx.moveTo(27, -15);
  ctx.bezierCurveTo(26, -19, 28, -22, 31, -22);
  ctx.bezierCurveTo(29, -20, 29, -17, 30, -14);
  ctx.closePath();
  // legs (front pair slightly apart, back pair slightly apart)
  ctx.roundRect(-23, 2, 5.5, 20, 2.5);
  ctx.roundRect(-16, 4, 5, 18, 2.5);
  ctx.roundRect(7, 4, 5, 18, 2.5);
  ctx.roundRect(13, 3, 5.5, 19, 2.5);
  // udder
  ctx.ellipse(-4, 9, 5, 3.5, 0, 0, Math.PI * 2);
  // tail with tuft
  ctx.moveTo(-25, -9);
  ctx.bezierCurveTo(-31, -6, -32, 2, -31, 11);
  ctx.lineTo(-29.5, 11);
  ctx.bezierCurveTo(-30, 3, -29, -4, -24, -6);
  ctx.closePath();
  ctx.ellipse(-30.3, 13, 2, 3, 0, 0, Math.PI * 2);
}

const COW_W = 90;
const COW_H = 64;
const COW_RES = 3;

/** Pre-render the cow once: dark silhouette, green rim light from the beam above, soft halo. */
function makeCowSprite(): HTMLCanvasElement {
  const sprite = document.createElement("canvas");
  sprite.width = COW_W * COW_RES;
  sprite.height = COW_H * COW_RES;
  const c = sprite.getContext("2d")!;

  // body layer
  const body = document.createElement("canvas");
  body.width = sprite.width;
  body.height = sprite.height;
  const b = body.getContext("2d")!;
  b.scale(COW_RES, COW_RES);
  b.translate(COW_W / 2, COW_H / 2);
  cowPath(b);
  b.fillStyle = "#0b140c";
  b.fill();
  // rim light: lit from the top by the beam
  b.globalCompositeOperation = "source-atop";
  b.setTransform(1, 0, 0, 1, 0, 0);
  const g = b.createLinearGradient(0, 0, 0, sprite.height);
  g.addColorStop(0.1, "rgba(170, 255, 120, 0.85)");
  g.addColorStop(0.32, "rgba(100, 255, 23, 0.25)");
  g.addColorStop(0.55, "rgba(100, 255, 23, 0)");
  b.fillStyle = g;
  b.fillRect(0, 0, sprite.width, sprite.height);

  // halo underneath, then the body on top
  c.shadowColor = "rgba(100, 255, 23, 0.9)";
  c.shadowBlur = 10 * COW_RES;
  c.drawImage(body, 0, 0);
  c.shadowBlur = 0;
  c.drawImage(body, 0, 0);
  return sprite;
}

export function AlienBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cowSprite = makeCowSprite();
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dark = document.documentElement.classList.contains("dark");

    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars: Star[] = [];
    const meteors: Meteor[] = [];
    let motes: Mote[] = [];
    let nextMeteor = performance.now() + rand(3000, 7000);

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

    const ufo = {
      phase: "idle" as UfoPhase,
      t0: performance.now(),
      next: performance.now() + rand(3500, 6000),
      fromX: 0,
      x: 0,
      y: 0,
      targetX: 0,
      dir: 1,
      beam: 0,
    };

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas!.width = Math.round(w * dpr);
      canvas!.height = Math.round(h * dpr);
      canvas!.style.width = `${w}px`;
      canvas!.style.height = `${h}px`;
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);

      const count = Math.min(420, Math.round((w * h) / 4200));
      stars = Array.from({ length: count }, () => {
        const roll = Math.random();
        return {
          x: Math.random() * w,
          y: Math.random() * h,
          z: Math.pow(Math.random(), 2.2),
          r: rand(0.3, 1.1),
          phase: Math.random() * Math.PI * 2,
          speed: rand(0.6, 2.4),
          hue: roll < 0.12 ? "green" : roll < 0.2 ? "cyan" : "white",
        };
      });
    }

    function starColor(s: Star, a: number) {
      if (!dark) return `rgba(40, 90, 30, ${a * 0.35})`;
      if (s.hue === "green") return `rgba(150, 255, 110, ${a})`;
      if (s.hue === "cyan") return `rgba(130, 230, 255, ${a})`;
      return `rgba(235, 245, 255, ${a})`;
    }

    function drawNebula(t: number) {
      const blobs = [
        { x: 0.18 + Math.sin(t * 0.00005) * 0.06, y: 0.28 + Math.cos(t * 0.00004) * 0.05, r: 0.55, c: [100, 255, 23], a: 0.07 },
        { x: 0.82 + Math.cos(t * 0.00004) * 0.05, y: 0.62 + Math.sin(t * 0.00006) * 0.06, r: 0.6, c: [130, 70, 255], a: 0.07 },
        { x: 0.55 + Math.sin(t * 0.00003) * 0.08, y: 0.95, r: 0.5, c: [0, 210, 170], a: 0.05 },
      ];
      const m = Math.max(w, h);
      for (const b of blobs) {
        const alpha = dark ? b.a : b.a * 0.45;
        const g = ctx!.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * m);
        g.addColorStop(0, `rgba(${b.c.join(",")}, ${alpha})`);
        g.addColorStop(1, `rgba(${b.c.join(",")}, 0)`);
        ctx!.fillStyle = g;
        ctx!.fillRect(0, 0, w, h);
      }
    }

    function drawStars(t: number, dt: number) {
      for (const s of stars) {
        if (!reduceMotion) {
          s.x -= (0.004 + s.z * 0.02) * dt;
          if (s.x < -4) {
            s.x = w + 4;
            s.y = Math.random() * h;
          }
        }
        const px = s.x + pointer.x * s.z * 18;
        const py = s.y + pointer.y * s.z * 18;
        const tw = 0.55 + 0.45 * Math.sin(s.phase + t * 0.001 * s.speed);
        const a = (0.25 + s.z * 0.75) * tw;
        const r = s.r + s.z * 1.1;
        ctx!.fillStyle = starColor(s, a);
        ctx!.beginPath();
        ctx!.arc(px, py, r, 0, Math.PI * 2);
        ctx!.fill();
        // soft glow on the brightest ones
        if (dark && s.z > 0.7 && tw > 0.8) {
          ctx!.fillStyle = starColor(s, 0.08);
          ctx!.beginPath();
          ctx!.arc(px, py, r * 4, 0, Math.PI * 2);
          ctx!.fill();
        }
      }
    }

    function drawMeteors(t: number, dt: number) {
      if (t > nextMeteor) {
        nextMeteor = t + rand(5000, 12000);
        const angle = rand(0.35, 0.6);
        const speed = rand(0.9, 1.4);
        meteors.push({
          x: rand(w * 0.2, w * 1.1),
          y: rand(-40, h * 0.3),
          vx: -Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: 1,
        });
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const m = meteors[i];
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.life -= dt * 0.0011;
        if (m.life <= 0) {
          meteors.splice(i, 1);
          continue;
        }
        const len = 140;
        const tx = m.x - m.vx * len;
        const ty = m.y - m.vy * len;
        const g = ctx!.createLinearGradient(m.x, m.y, tx, ty);
        const a = Math.min(1, m.life * 1.5) * (dark ? 0.9 : 0.4);
        g.addColorStop(0, `rgba(200, 255, 170, ${a})`);
        g.addColorStop(0.3, `rgba(100, 255, 23, ${a * 0.45})`);
        g.addColorStop(1, "rgba(100, 255, 23, 0)");
        ctx!.strokeStyle = g;
        ctx!.lineWidth = 1.6;
        ctx!.lineCap = "round";
        ctx!.beginPath();
        ctx!.moveTo(m.x, m.y);
        ctx!.lineTo(tx, ty);
        ctx!.stroke();
      }
    }

    function drawUfo(x: number, y: number, s: number, t: number, tilt: number) {
      ctx!.save();
      ctx!.translate(x, y);
      ctx!.rotate(tilt);
      ctx!.scale(s, s);

      // underside glow
      const glow = ctx!.createRadialGradient(0, 8, 0, 0, 8, 70);
      glow.addColorStop(0, `rgba(100, 255, 23, ${0.28 + ufo.beam * 0.3})`);
      glow.addColorStop(1, "rgba(100, 255, 23, 0)");
      ctx!.fillStyle = glow;
      ctx!.beginPath();
      ctx!.ellipse(0, 8, 70, 34, 0, 0, Math.PI * 2);
      ctx!.fill();

      // dome
      const dome = ctx!.createLinearGradient(0, -24, 0, -4);
      dome.addColorStop(0, "rgba(200, 255, 220, 0.9)");
      dome.addColorStop(1, "rgba(60, 170, 110, 0.55)");
      ctx!.fillStyle = dome;
      ctx!.beginPath();
      ctx!.ellipse(0, -5, 18, 17, 0, Math.PI, 0);
      ctx!.fill();
      // dome highlight
      ctx!.fillStyle = "rgba(255,255,255,0.55)";
      ctx!.beginPath();
      ctx!.ellipse(-6, -14, 4, 6, -0.5, 0, Math.PI * 2);
      ctx!.fill();

      // saucer
      const hull = ctx!.createLinearGradient(0, -8, 0, 10);
      hull.addColorStop(0, "#e9eef2");
      hull.addColorStop(0.45, "#9aa6b1");
      hull.addColorStop(1, "#3b434b");
      ctx!.fillStyle = hull;
      ctx!.beginPath();
      ctx!.ellipse(0, 0, 46, 11, 0, 0, Math.PI * 2);
      ctx!.fill();
      // rim line
      ctx!.strokeStyle = "rgba(255,255,255,0.35)";
      ctx!.lineWidth = 0.8;
      ctx!.beginPath();
      ctx!.ellipse(0, -1, 44, 8, 0, Math.PI * 0.05, Math.PI * 0.95);
      ctx!.stroke();
      // bottom emitter
      ctx!.fillStyle = `rgba(160, 255, 110, ${0.6 + ufo.beam * 0.4})`;
      ctx!.beginPath();
      ctx!.ellipse(0, 9, 12, 3.2, 0, 0, Math.PI * 2);
      ctx!.fill();

      // chasing rim lights
      const n = 7;
      for (let i = 0; i < n; i++) {
        const ang = Math.PI * (0.12 + (0.76 * i) / (n - 1));
        const lx = Math.cos(ang) * 38 * -1;
        const ly = Math.sin(ang) * 5 + 2;
        const on = (Math.floor(t / 110) % n) === i;
        ctx!.fillStyle = on ? "rgba(210,255,160,1)" : "rgba(100,255,23,0.45)";
        ctx!.beginPath();
        ctx!.arc(lx, ly, on ? 2.2 : 1.5, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.restore();
    }

    function drawBeam(x: number, topY: number, groundY: number, s: number, t: number, cowT: number) {
      const a = ufo.beam;
      if (a <= 0.01) return;
      const topW = 12 * s;
      const botW = 70 * s;

      ctx!.save();
      ctx!.beginPath();
      ctx!.moveTo(x - topW, topY);
      ctx!.lineTo(x + topW, topY);
      ctx!.lineTo(x + botW, groundY);
      ctx!.lineTo(x - botW, groundY);
      ctx!.closePath();
      ctx!.clip();

      const g = ctx!.createLinearGradient(0, topY, 0, groundY);
      g.addColorStop(0, `rgba(170, 255, 120, ${0.45 * a})`);
      g.addColorStop(0.6, `rgba(100, 255, 23, ${0.16 * a})`);
      g.addColorStop(1, `rgba(100, 255, 23, ${0.04 * a})`);
      ctx!.fillStyle = g;
      ctx!.fillRect(x - botW, topY, botW * 2, groundY - topY);

      // rising scan rings
      const span = groundY - topY;
      for (let i = 0; i < 6; i++) {
        const p = 1 - (((t * 0.00035 + i / 6) % 1));
        const yy = topY + p * span;
        const halfW = topW + (botW - topW) * p;
        ctx!.strokeStyle = `rgba(200, 255, 170, ${0.28 * a * (1 - p * 0.6)})`;
        ctx!.lineWidth = 1.2;
        ctx!.beginPath();
        ctx!.ellipse(x, yy, halfW, halfW * 0.12, 0, 0, Math.PI * 2);
        ctx!.stroke();
      }

      // particles
      for (const m of motes) {
        m.y -= m.vy;
        if (m.y < topY) {
          m.y = groundY;
          m.x = rand(-1, 1);
        }
        const p = (m.y - topY) / span;
        const halfW = topW + (botW - topW) * p;
        ctx!.fillStyle = `rgba(210, 255, 180, ${m.a * a})`;
        ctx!.beginPath();
        ctx!.arc(x + m.x * halfW * 0.9, m.y, m.r, 0, Math.PI * 2);
        ctx!.fill();
      }
      ctx!.restore();

      // the cow being abducted
      if (cowT >= 0 && cowT < 1) {
        const k = easeInOut(cowT);
        const cy = groundY - 20 * s - (groundY - topY - 10 * s) * k;
        const scale = s * (1.05 - 0.6 * k);
        const alpha = Math.min(1, cowT * 6) * (1 - easeIn(Math.max(0, (cowT - 0.8) / 0.2)));
        ctx!.save();
        ctx!.translate(x + Math.sin(cowT * 9) * 6 * s, cy);
        ctx!.rotate(Math.sin(cowT * 5) * 0.3 + cowT * 0.6);
        ctx!.scale(ufo.dir * scale, scale);
        ctx!.globalAlpha = alpha * a;
        ctx!.drawImage(cowSprite, -COW_W / 2, -COW_H / 2, COW_W, COW_H);
        ctx!.restore();
      }
    }

    function updateUfo(t: number) {
      const s = w < 768 ? 0.65 : 1;
      const hoverY = h * 0.16;
      const groundY = h * 0.9;
      const bob = Math.sin(t * 0.002) * 5;
      const el = t - ufo.t0;

      if (ufo.phase === "idle") {
        ufo.beam = 0;
        if (t > ufo.next) {
          ufo.dir = Math.random() > 0.5 ? 1 : -1;
          ufo.fromX = ufo.dir > 0 ? -80 : w + 80;
          ufo.targetX = rand(w * 0.2, w * 0.8);
          ufo.phase = "enter";
          ufo.t0 = t;
          motes = Array.from({ length: 22 }, () => ({
            x: rand(-1, 1),
            y: rand(hoverY, groundY),
            vy: rand(0.5, 1.4),
            r: rand(0.6, 1.8),
            a: rand(0.3, 0.9),
          }));
        }
        return;
      }

      const ENTER = 3200;
      const BEAM = 6200;
      const EXIT = 1400;
      let tilt = 0;
      let cowT = -1;

      if (ufo.phase === "enter") {
        const p = Math.min(1, el / ENTER);
        const k = easeInOut(p);
        ufo.x = ufo.fromX + (ufo.targetX - ufo.fromX) * k;
        ufo.y = hoverY - 60 * (1 - k) + bob;
        tilt = ufo.dir * 0.18 * Math.sin(Math.PI * p);
        if (p >= 1) {
          ufo.phase = "beam";
          ufo.t0 = t;
        }
      } else if (ufo.phase === "beam") {
        const p = Math.min(1, el / BEAM);
        ufo.x = ufo.targetX + Math.sin(t * 0.0013) * 3;
        ufo.y = hoverY + bob;
        ufo.beam = p < 0.1 ? p / 0.1 : p > 0.9 ? (1 - p) / 0.1 : 1;
        cowT = Math.max(0, (p - 0.1) / 0.78);
        if (p >= 1) {
          ufo.phase = "exit";
          ufo.t0 = t;
          ufo.beam = 0;
        }
      } else if (ufo.phase === "exit") {
        const p = Math.min(1, el / EXIT);
        const k = easeIn(p);
        const toX = ufo.dir > 0 ? w + 200 : -200;
        ufo.x = ufo.targetX + (toX - ufo.targetX) * k;
        ufo.y = hoverY + bob - 140 * k;
        tilt = ufo.dir * 0.25 * p;
        // warp streak
        if (p > 0.05) {
          const g = ctx!.createLinearGradient(ufo.x, ufo.y, ufo.x - ufo.dir * 180 * k, ufo.y + 60 * k);
          g.addColorStop(0, `rgba(160,255,110,${0.5 * (1 - p)})`);
          g.addColorStop(1, "rgba(100,255,23,0)");
          ctx!.strokeStyle = g;
          ctx!.lineWidth = 6 * s;
          ctx!.beginPath();
          ctx!.moveTo(ufo.x, ufo.y);
          ctx!.lineTo(ufo.x - ufo.dir * 180 * k, ufo.y + 60 * k);
          ctx!.stroke();
        }
        if (p >= 1) {
          ufo.phase = "idle";
          ufo.next = t + rand(14000, 26000);
        }
      }

      drawBeam(ufo.x, ufo.y + 9 * s, groundY, s, t, cowT);
      drawUfo(ufo.x, ufo.y, s, t, tilt);
    }

    let last = performance.now();
    let raf = 0;

    function frame(t: number) {
      const dt = Math.min(50, t - last);
      last = t;
      pointer.x += (pointer.tx - pointer.x) * 0.04;
      pointer.y += (pointer.ty - pointer.y) * 0.04;

      ctx!.clearRect(0, 0, w, h);
      drawNebula(t);
      drawStars(t, dt);
      if (!reduceMotion) {
        drawMeteors(t, dt);
        updateUfo(t);
      }
      raf = requestAnimationFrame(frame);
    }

    function onPointerMove(e: PointerEvent) {
      pointer.tx = e.clientX / w - 0.5;
      pointer.ty = e.clientY / h - 0.5;
    }

    function onResize() {
      resize();
    }

    const themeObserver = new MutationObserver(() => {
      dark = document.documentElement.classList.contains("dark");
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });

    resize();
    raf = requestAnimationFrame(frame);
    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    return () => {
      cancelAnimationFrame(raf);
      themeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: -1 }}
    />
  );
}
