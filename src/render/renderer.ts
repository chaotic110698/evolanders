import { FOOD_RADIUS, WORLD_H, WORLD_W, type World } from '../sim/world';

/** Dessine la mare plein écran (le monde est mis à l'échelle pour couvrir le canvas). */
export class Renderer {
  private ctx: CanvasRenderingContext2D;
  private scale = 1;
  private offX = 0;
  private offY = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D indisponible');
    this.ctx = ctx;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    // Plein écran : on « couvre » en gardant les proportions.
    this.scale = Math.max(w / WORLD_W, h / WORLD_H) * dpr;
    this.offX = (this.canvas.width - WORLD_W * this.scale) / 2;
    this.offY = (this.canvas.height - WORLD_H * this.scale) / 2;
  }

  draw(world: World): void {
    const { ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const g = ctx.createLinearGradient(0, 0, 0, this.canvas.height);
    g.addColorStop(0, '#12404f');
    g.addColorStop(1, '#0a2530');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.setTransform(this.scale, 0, 0, this.scale, this.offX, this.offY);

    ctx.fillStyle = '#b6e36b';
    for (const f of world.food) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, FOOD_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const c of world.creatures) {
      // Opacité : apparition des nouveau-nés, fondu des morts, vigueur.
      const fade = c.dying !== undefined ? Math.max(0, c.dying / 2) : c.appear;
      ctx.globalAlpha = fade * (0.55 + 0.45 * c.energy);
      const hue = (c.lineage * 57) % 360;
      ctx.fillStyle = `hsl(${hue} 70% 62%)`;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.genes.size * 1.3, c.genes.size, c.angle, 0, Math.PI * 2);
      ctx.fill();
      // Petit œil vers l'avant.
      ctx.fillStyle = '#0b1d26';
      ctx.beginPath();
      ctx.arc(
        c.x + Math.cos(c.angle) * c.genes.size * 0.8,
        c.y + Math.sin(c.angle) * c.genes.size * 0.8,
        Math.max(1.5, c.genes.size * 0.18), 0, Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Indicateur provisoire (les vrais panneaux arrivent à l'étape 4).
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const living = world.creatures.filter((c) => c.dying === undefined).length;
    ctx.font = `${Math.round(14 * (window.devicePixelRatio || 1))}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText(`Génération ${world.generation} · ${living} créatures`, 16, 28 * (window.devicePixelRatio || 1));
  }
}
