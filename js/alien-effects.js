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
