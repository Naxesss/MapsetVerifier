/** Either kind of 2D context: shapes are drawn the same into a sprite as onto a row. */
export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * How finely a sprite follows positions between whole screen pixels. Four steps put a shape at
 * most an eighth of a pixel from where drawing it directly would.
 */
const SUBPIXEL_STEPS = 4;
const MAX_SPRITES = 3000;
const sprites = new Map<string, ImageBitmap>();

const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

/** A short id for a theme part, so sprites of different looks don't share a key. */
export function spriteKeyOf(value: object) {
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return id;
}

function snapToSubpixel(devicePosition: number) {
  let whole = Math.floor(devicePosition);
  let step = Math.round((devicePosition - whole) * SUBPIXEL_STEPS);
  if (step === SUBPIXEL_STEPS) {
    whole += 1;
    step = 0;
  }
  return { whole, step };
}

function evictOldest() {
  // Maps keep the order things were added in: the first quarter are the oldest.
  let toRemove = Math.ceil(MAX_SPRITES / 4);
  for (const [key, bitmap] of sprites) {
    bitmap.close();
    sprites.delete(key);
    toRemove -= 1;
    if (toRemove === 0) {
      break;
    }
  }
}

export type SpriteStamper = {
  /**
   * Draws the shape `draw` makes around (0, 0) at (x, y), from a copy drawn the first time.
   * `halfWidth` and `halfHeight` must hold all of it, its outline and soft edge included.
   */
  stamp(
    key: string,
    x: number,
    y: number,
    halfWidth: number,
    halfHeight: number,
    draw: (spriteCtx: Canvas2D) => void
  ): void;
};

/**
 * Stamps shapes from pictures drawn once, instead of drawing each shape again: a zoom step
 * redraws thousands of circles, and each costs several calls and its own pass on the graphics
 * card. The pictures are drawn at the screen's own scale and at the same fraction of a pixel, so
 * they look as the shapes would drawn directly.
 *
 * Made per drawing, after the context has been moved and scaled for it (only moved and scaled:
 * not turned).
 */
export function createSpriteStamper(ctx: CanvasRenderingContext2D): SpriteStamper {
  const transform = ctx.getTransform();
  const scale = transform.a;
  const scaleY = transform.d;

  return {
    stamp(key, x, y, halfWidth, halfHeight, draw) {
      const left = snapToSubpixel(transform.e + scale * (x - halfWidth));
      const top = snapToSubpixel(transform.f + scaleY * (y - halfHeight));
      const fullKey = `${key}|${scale}|${scaleY}|${left.step}|${top.step}`;

      let sprite = sprites.get(fullKey);
      if (!sprite) {
        const canvas = new OffscreenCanvas(
          Math.ceil(halfWidth * 2 * scale) + 2,
          Math.ceil(halfHeight * 2 * scaleY) + 2
        );
        const spriteCtx = canvas.getContext('2d');
        if (!spriteCtx) {
          return;
        }
        spriteCtx.setTransform(
          scale,
          0,
          0,
          scaleY,
          left.step / SUBPIXEL_STEPS + halfWidth * scale,
          top.step / SUBPIXEL_STEPS + halfHeight * scaleY
        );
        draw(spriteCtx);
        if (sprites.size >= MAX_SPRITES) {
          evictOldest();
        }
        // An ImageBitmap stays on the graphics card, so stamping it sends nothing over again.
        sprite = canvas.transferToImageBitmap();
        sprites.set(fullKey, sprite);
      }

      // Placed in the row's own units, which land on whole screen pixels: changing the context's
      // transform around every stamp costs about as much as the stamp.
      ctx.drawImage(
        sprite,
        (left.whole - transform.e) / scale,
        (top.whole - transform.f) / scaleY,
        sprite.width / scale,
        sprite.height / scaleY
      );
    },
  };
}
