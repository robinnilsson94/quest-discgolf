import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';

export const FONT = "Barlow, system-ui, sans-serif";
/** Smalt typsnitt för rubriker och siffror. */
export const TITLE_FONT = "'Barlow Condensed', system-ui, sans-serif";

export const COLORS = {
  glass: 'rgba(11, 17, 23, 0.98)',
  side: 'rgba(255, 255, 255, 0.045)',
  tile: 'rgba(255, 255, 255, 0.08)',
  tileHover: 'rgba(255, 255, 255, 0.2)',
  line: 'rgba(255, 255, 255, 0.14)',
  text: '#ffffff',
  soft: '#b4c0c9',
  accent: '#ffb238',
  onAccent: '#161006',
  danger: '#ff7a66',
} as const;

const FACES = [
  ['Barlow Condensed', '600', 'barlow-condensed-latin-600-normal'], ['Barlow Condensed', '700', 'barlow-condensed-latin-700-normal'],
  ['Barlow', '500', 'barlow-latin-500-normal'], ['Barlow', '600', 'barlow-latin-600-normal'],
] as const;

/** Hämtar typsnitten. Utan dem ritas texten med systemets eget. */
export async function loadFonts(): Promise<void> {
  await Promise.all(FACES.map(async ([family, weight, file]) => {
    try {
      document.fonts.add(await new FontFace(family, `url(${import.meta.env.BASE_URL}fonts/${file}.woff2)`, { weight }).load());
    } catch (error) {
      console.warn(`Typsnittet ${file} kunde inte laddas`, error);
    }
  }));
}

export interface Panel {
  mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  context: CanvasRenderingContext2D;
  texture: CanvasTexture;
}

/** En rektangel med en ritbar yta. Bredden i meter; höjden följer pixlarnas proportioner. */
export function createPanel(width: number, pixelsX: number, pixelsY: number, onTop: boolean): Panel {
  const canvas = document.createElement('canvas');
  canvas.width = pixelsX;
  canvas.height = pixelsY;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const mesh = new Mesh(
    new PlaneGeometry(width, (width * pixelsY) / pixelsX),
    new MeshBasicMaterial({ map: texture, toneMapped: false, fog: false, transparent: onTop, depthTest: !onTop, depthWrite: !onTop }),
  );
  if (onTop) mesh.renderOrder = 900;
  return { mesh, context: canvas.getContext('2d')!, texture };
}

export function box(c: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number, fill: string): void {
  c.fillStyle = fill;
  c.beginPath();
  c.roundRect(x, y, width, height, radius);
  c.fill();
}

/** Delar texten i rader som ryms på bredden. Radbrytningar i texten behålls. */
export function wrap(c: CanvasRenderingContext2D, text: string, width: number): string[] {
  return text.split('\n').flatMap((part) => {
    const lines: string[] = [];
    let line = '';
    for (const word of part.split(' ')) {
      const longer = line ? `${line} ${word}` : word;
      if (line && c.measureText(longer).width > width) {
        lines.push(line);
        line = word;
      } else line = longer;
    }
    return [...lines, line];
  });
}

/** Kort text på mörk platta. Första raden är stor. */
export class Label {
  private readonly panel: Panel;
  readonly mesh: Panel['mesh'];
  private text = '';

  constructor(width: number, private readonly big: number) {
    this.panel = createPanel(width, 1024, 256, true);
    this.mesh = this.panel.mesh;
    this.mesh.visible = false;
  }

  show(text: string): void {
    this.mesh.visible = true;
    if (text === this.text) return;
    this.text = text;
    const { context: c, texture } = this.panel, [title, ...rest] = text.split('\n');
    c.clearRect(0, 0, 1024, 256);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 ${this.big}px ${TITLE_FONT}`;
    const small = `600 46px ${FONT}`, w1 = c.measureText(title!).width;
    c.font = small;
    const width = Math.min(1024, Math.max(w1, ...rest.map((r) => c.measureText(r).width)) + 90), height = Math.min(256, this.big * 1.15 + rest.length * 60 + 20);
    box(c, 512 - width / 2, 128 - height / 2, width, height, 40, 'rgba(11, 17, 23, 0.82)');
    const top = 128 - height / 2;
    c.fillStyle = COLORS.accent;
    c.font = `700 ${this.big}px ${TITLE_FONT}`;
    c.fillText(title!, 512, top + 12 + this.big * 0.58, 960);
    c.fillStyle = COLORS.text;
    c.font = small;
    rest.forEach((line, i) => c.fillText(line, 512, top + this.big * 1.15 + 30 + i * 58, 960));
    texture.needsUpdate = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}
