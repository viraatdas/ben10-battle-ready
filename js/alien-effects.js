(() => {
    "use strict";

    const TAU = Math.PI * 2;
    const clamp01 = value => Math.max(0, Math.min(1, value));
    const easeOut = (p, power) => 1 - (1 - p) ** power;
    const between = (min, max) => min + Math.random() * (max - min);
    const many = (count, make) => Array.from({ length: count }, (_, i) => make(i));
    // Progress of one part that starts late but ends together with the effect.
    const stagger = (p, delay) => clamp01((p - delay) / (1 - delay));

    function stroke(ctx, style, width, alpha, trace) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        trace();
        ctx.stroke();
    }

    function polygon(ctx, style, points) {
        ctx.fillStyle = style;
        ctx.beginPath();
        for (const [x, y] of points) ctx.lineTo(x, y);
        ctx.fill();
    }

    function withStops(gradient, stops) {
        for (const [offset, color] of stops) gradient.addColorStop(offset, color);
        return gradient;
    }

    // `paint` is a radial gradient of radius 1, stretched over the ellipse.
    function blob(ctx, paint, alpha, x, y, rx, ry) {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(rx, ry);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = paint;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
    }

    // draw(ctx, p, color, parts) works in stage px, +x forward, with the origin `rise` px above
    // the alien's feet. p runs 0..1 over `duration` ms. `shake` is the peak shake in px.
    const EFFECTS = {
        freeze: {
            duration: 720, rise: 54, shake: 0,
            parts: () => many(26, i => ({
                delay: between(0, 0.22), distance: between(45, 150), lift: between(-35, 35), arc: between(12, 40),
                size: between(2, 7), spin: between(-1.25, 1.25), color: i % 3 ? "#79dfff" : "#ffffff"
            })),
            draw(ctx, p, color, shards) {
                stroke(ctx, "#bff7ff", 3.5 - p * 2, (1 - p) * 0.62, () => {
                    ctx.moveTo(0, 0);
                    ctx.quadraticCurveTo(60 * p, -18, 35 + 145 * p, Math.sin(p * Math.PI) * 7);
                });
                for (const { delay, distance, lift, arc, size, spin, color: ice } of shards) {
                    const q = stagger(p, delay);
                    const fade = Math.sin(q * Math.PI);
                    const s = size * (0.55 + fade);
                    ctx.save();
                    ctx.translate(distance * q, lift * q - fade * arc);
                    ctx.rotate(spin * q);
                    ctx.globalAlpha = fade * 0.9;
                    polygon(ctx, ice, [[s * 1.8, 0], [0, -s * 0.58], [-s, 0], [0, s * 0.58]]);
                    ctx.restore();
                }
            }
        },

        slam: {
            duration: 680, rise: 0, shake: 5.5,
            parts: () => [-3, -2, -1, 1, 2, 3],
            draw(ctx, p, color, cracks) {
                const radius = 10 + easeOut(p, 3) * 105;
                stroke(ctx, color, 5 - p * 3, (1 - p) * 0.85, () => ctx.arc(0, 0, radius, 0, TAU));
                stroke(ctx, "#fff1c7", 2, (1 - p) * 0.45, () => ctx.arc(0, 0, radius * 0.68, 0, TAU));
                stroke(ctx, "#8b6138", 2, (1 - p) * 0.65, () => {
                    for (const i of cracks) {
                        const angle = -Math.PI / 2 + i * 0.17;
                        const outer = radius * (0.52 + Math.abs(i) * 0.065);
                        ctx.moveTo(Math.cos(angle) * radius * 0.25, Math.sin(angle) * radius * 0.08);
                        ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer * 0.32);
                    }
                });
            }
        },

        sonic: {
            duration: 940, rise: 36, shake: 1.15,
            parts: () => [0, 1, 2],
            draw(ctx, p, color, rings) {
                for (const i of rings) {
                    const q = stagger(p, i * 0.14);
                    const eased = easeOut(q, 2);
                    const radius = 8 + eased * 70;
                    stroke(ctx, i % 2 ? "#ffffff" : color, 4 - q * 2.1, Math.sin(q * Math.PI) * 0.92,
                        () => ctx.ellipse(8 + eased * 52, 0, radius * 0.45, radius, 0, 0, TAU));
                }
            }
        },

        gale: {
            duration: 820, rise: 46, shake: 0,
            parts: () => ({
                blades: many(4, i => ({ delay: i * 0.13, y: between(-10, 10), tilt: between(-0.2, 0.2), size: between(26, 36) })),
                shards: many(9, () => ({
                    delay: between(0, 0.3), distance: between(80, 185), y: between(-30, 30), flutter: between(6, 14),
                    size: between(6, 10), spin: between(3, 7), tumble: between(6, 11)
                }))
            }),
            draw(ctx, p, color, { blades, shards }) {
                for (const { delay, y, tilt, size } of blades) {
                    const q = clamp01((p - delay) / 0.6);
                    const r = size * (0.55 + 0.6 * q);
                    ctx.save();
                    ctx.translate(8 + easeOut(q, 1.4) * 165, y);
                    ctx.rotate(tilt);
                    ctx.globalAlpha = Math.sin(q * Math.PI) ** 0.7;
                    ctx.fillStyle = withStops(ctx.createLinearGradient(-r * 0.6, 0, r * 0.4, 0),
                        [[0, `${color}00`], [0.65, color], [1, "#ffffff"]]);
                    ctx.beginPath();
                    ctx.moveTo(-r * 0.6, -r);
                    ctx.quadraticCurveTo(r * 1.35, 0, -r * 0.6, r);
                    ctx.quadraticCurveTo(r * 0.45, 0, -r * 0.6, -r);
                    ctx.fill();
                    ctx.restore();
                }
                for (const { delay, distance, y, flutter, size: s, spin, tumble } of shards) {
                    const q = stagger(p, delay);
                    ctx.save();
                    ctx.translate(distance * easeOut(q, 1.4), y + Math.sin(q * 9) * flutter);
                    ctx.rotate(spin * q);
                    ctx.scale(1, Math.cos(tumble * q));
                    ctx.globalAlpha = Math.sin(q * Math.PI) ** 0.5;
                    // One sheet folded along the x axis: a lit half and a shaded half.
                    polygon(ctx, "#ffffff", [[s, 0], [s * 0.2, -s * 0.8], [-s, -s * 0.45], [-s * 0.7, 0]]);
                    polygon(ctx, "#aab6c2", [[s, 0], [s * 0.1, s * 0.6], [-s * 0.7, 0]]);
                    ctx.restore();
                }
            }
        },

        spin: {
            duration: 720, rise: 0, shake: 0,
            parts: () => ({
                loops: [[-8, 40], [-26, 54], [-46, 50], [-64, 36]].flatMap(([y, rx]) => {
                    const phase = between(0, TAU);
                    return [{ y, rx, phase }, { y, rx, phase: phase + Math.PI }];
                }),
                sparks: many(18, i => ({
                    delay: between(0, 0.45), angle: between(0, TAU), y: between(-66, -6), reach: between(35, 75),
                    size: between(1, 2.2), white: i % 2
                }))
            }),
            draw(ctx, p, color, { loops, sparks }) {
                ctx.globalAlpha = Math.min(1, p * 8, (1 - p) * 2.6);
                for (const { y, rx, phase } of loops) {
                    const w = rx * (0.45 + 0.55 * easeOut(p, 3));
                    const h = w * 0.3;
                    const edge = (i, thickness) => {
                        const angle = phase + p * TAU * 2.6 + i * 0.13;
                        const inset = thickness * Math.sin((i / 24) ** 2 * Math.PI);
                        return [Math.cos(angle) * (w - inset), y + Math.sin(angle) * (h - inset * 0.3) - inset];
                    };
                    // The far side of each loop is faint, so it reads as passing behind the alien.
                    const paint = withStops(ctx.createLinearGradient(0, y - h, 0, y + h),
                        [[0, `${color}30`], [0.6, color], [1, "#ffffff"]]);
                    polygon(ctx, paint, [...many(25, i => edge(i, 0)), ...many(25, i => edge(24 - i, 4.5))]);
                }
                ctx.lineCap = "round";
                for (const { delay, angle, y, reach, size, white } of sparks) {
                    const q = stagger(p, delay);
                    const at = t => {
                        const r = 34 + reach * easeOut(t, 2);
                        return [Math.cos(angle + t * 1.5) * r, y + Math.sin(angle + t * 1.5) * r * 0.3];
                    };
                    stroke(ctx, white ? "#ffffff" : color, size, Math.sin(q * Math.PI), () => {
                        ctx.moveTo(...at(Math.max(0, q - 0.14)));
                        ctx.lineTo(...at(q));
                    });
                }
            }
        },

        spores: {
            duration: 960, rise: 30, shake: 0,
            parts: () => ({
                puffs: many(8, i => ({ angle: i * TAU / 8 + between(-0.3, 0.3), reach: between(24, 58), size: between(26, 40) })),
                spores: many(44, () => ({
                    delay: between(0, 0.3), angle: between(0, TAU), reach: between(18, 92), size: between(3.5, 9),
                    float: between(8, 34), sway: between(2, 7), phase: between(0, TAU)
                }))
            }),
            draw(ctx, p, color, { puffs, spores }) {
                const radial = (inner, stops) => withStops(ctx.createRadialGradient(0, 0, inner, 0, 0, 1), stops);
                const glow = radial(0, [[0, "#ffffff"], [0.3, color], [1, `${color}00`]]);
                const haze = radial(0, [[0, `${color}c0`], [1, `${color}00`]]);
                const ring = radial(0.6, [[0, `${color}00`], [0.7, color], [1, `${color}00`]]);
                const spread = easeOut(p, 2.5);
                const fade = Math.min(1, p * 7, (1 - p) * 1.6);
                const width = 16 + spread * 92;
                blob(ctx, ring, fade * 0.8, 0, this.rise, width, width * 0.3);
                for (const { angle, reach, size } of puffs) {
                    const r = size * (0.5 + 0.7 * spread);
                    blob(ctx, haze, fade * 0.6, Math.cos(angle) * reach * spread, Math.sin(angle) * reach * 0.6 * spread - p * 12, r, r);
                }
                for (const { delay, angle, reach, size, float, sway, phase } of spores) {
                    const q = stagger(p, delay);
                    const out = reach * easeOut(q, 2.5);
                    const r = size * (0.7 + 0.3 * Math.sin(phase + q * 12));
                    blob(ctx, glow, Math.sin(q * Math.PI) ** 0.6, Math.cos(angle) * out + Math.sin(phase + q * 6) * sway,
                        Math.sin(angle) * out * 0.6 - float * q, r, r);
                }
            }
        }
    };

    window.AlienEffects = class {
        constructor(host) {
            this.canvas = document.createElement("canvas");
            this.canvas.setAttribute("aria-hidden", "true");
            this.canvas.style.cssText =
                "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:10";
            host.appendChild(this.canvas);
            this.ctx = this.canvas.getContext("2d");
            this.reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
            this.live = [];
            this.frame = 0;
        }

        // x, y: the alien's feet in stage units. facing: 1 right, -1 left. color: "#rrggbb".
        play(kind, { x, y }, facing, color) {
            const effect = EFFECTS[kind];
            if (!effect) throw new Error(`Unknown alien effect "${kind}"`);
            this.live.push({ effect, x, y, facing, color, parts: effect.parts(), start: performance.now() });
            if (!this.frame) this.frame = requestAnimationFrame(now => this.draw(now));
        }

        draw(now) {
            const { canvas, ctx } = this;
            // The emulator scales the stage with a CSS transform, which only the client rect includes.
            const box = canvas.getBoundingClientRect();
            const width = Math.round(box.width * devicePixelRatio);
            const height = Math.round(box.height * devicePixelRatio);
            if (canvas.width !== width) canvas.width = width;
            if (canvas.height !== height) canvas.height = height;
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, width, height);
            ctx.scale(width / 600, height / 400);

            // A frame's timestamp can be slightly older than the play() call that requested it.
            for (const item of this.live) item.p = Math.max(0, (now - item.start) / item.effect.duration);
            this.live = this.live.filter(item => item.p < 1);
            if (!this.reducedMotion.matches) {
                const shake = Math.max(0, ...this.live.map(({ effect, p }) => effect.shake * (1 - p / 0.75)));
                ctx.translate(Math.sin(now * 0.16) * shake, Math.cos(now * 0.21) * shake * 0.42);
            }
            for (const { effect, x, y, facing, color, parts, p } of this.live) {
                ctx.save();
                ctx.translate(x, y - effect.rise);
                ctx.scale(facing, 1);
                effect.draw(ctx, p, color, parts);
                ctx.restore();
            }
            this.frame = this.live.length ? requestAnimationFrame(next => this.draw(next)) : 0;
        }

        destroy() {
            cancelAnimationFrame(this.frame);
            this.canvas.remove();
        }
    };
})();
