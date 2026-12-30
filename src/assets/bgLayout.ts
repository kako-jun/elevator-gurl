/**
 * 香港夜景背景 (Issue #66) のスプライト配置レイアウト。
 *
 * tools/gen_hk_bg.py が生成する。手で編集しないこと。
 * 素材はビル1棟ずつのスプライト (public/assets/bg/) で、x/y は
 * 背景キャンバス (640x904) 上の切り出し原点。
 * layer はパララックス層 (far = 遠景 / mid = 中景)。配列順 = 描画順。
 */
export interface BgSpriteEntry {
  /** スプライト名 (棟の識別子) */
  name: string
  /** public からのパス */
  path: string
  /** パララックス層 */
  layer: 'far' | 'mid'
  /** 背景キャンバス上の X (切り出し原点) */
  x: number
  /** 背景キャンバス上の Y (切り出し原点) */
  y: number
}

export const BG_SPRITES: readonly BgSpriteEntry[] = [
  { name: 'sky', path: '/assets/bg/sky.png', layer: 'far', x: 0, y: 0 },
  {
    name: 'f01-slab',
    path: '/assets/bg/towers/f01-slab.png',
    layer: 'far',
    x: 0,
    y: 120,
  },
  {
    name: 'f02-spire',
    path: '/assets/bg/towers/f02-spire.png',
    layer: 'far',
    x: 58,
    y: 30,
  },
  {
    name: 'f03-stepped',
    path: '/assets/bg/towers/f03-stepped.png',
    layer: 'far',
    x: 108,
    y: 104,
  },
  {
    name: 'f04-twin',
    path: '/assets/bg/towers/f04-twin.png',
    layer: 'far',
    x: 186,
    y: 36,
  },
  {
    name: 'f05-crane',
    path: '/assets/bg/towers/f05-crane.png',
    layer: 'far',
    x: 236,
    y: 100,
  },
  {
    name: 'f06-spire',
    path: '/assets/bg/towers/f06-spire.png',
    layer: 'far',
    x: 328,
    y: 42,
  },
  {
    name: 'f07-slab',
    path: '/assets/bg/towers/f07-slab.png',
    layer: 'far',
    x: 380,
    y: 132,
  },
  {
    name: 'f08-stepped',
    path: '/assets/bg/towers/f08-stepped.png',
    layer: 'far',
    x: 454,
    y: 28,
  },
  {
    name: 'f09-twin',
    path: '/assets/bg/towers/f09-twin.png',
    layer: 'far',
    x: 512,
    y: 128,
  },
  {
    name: 'f10-spire',
    path: '/assets/bg/towers/f10-spire.png',
    layer: 'far',
    x: 576,
    y: 56,
  },
  {
    name: 'ridge-1',
    path: '/assets/bg/towers/ridge-1.png',
    layer: 'far',
    x: 0,
    y: 300,
  },
  {
    name: 'ridge-2',
    path: '/assets/bg/towers/ridge-2.png',
    layer: 'far',
    x: 96,
    y: 334,
  },
  {
    name: 'ridge-3',
    path: '/assets/bg/towers/ridge-3.png',
    layer: 'far',
    x: 430,
    y: 316,
  },
  {
    name: 'ridge-4',
    path: '/assets/bg/towers/ridge-4.png',
    layer: 'far',
    x: 520,
    y: 360,
  },
  {
    name: 'ridge-5',
    path: '/assets/bg/towers/ridge-5.png',
    layer: 'far',
    x: 592,
    y: 316,
  },
  {
    name: 'b1-corner-tonglau',
    path: '/assets/bg/buildings/b1-corner-tonglau.png',
    layer: 'mid',
    x: 0,
    y: 444,
  },
  {
    name: 'b2-green-tile',
    path: '/assets/bg/buildings/b2-green-tile.png',
    layer: 'mid',
    x: 98,
    y: 401,
  },
  {
    name: 'b3-narrow-ac',
    path: '/assets/bg/buildings/b3-narrow-ac.png',
    layer: 'mid',
    x: 202,
    y: 472,
  },
  {
    name: 'b4-ghost-ad',
    path: '/assets/bg/buildings/b4-ghost-ad.png',
    layer: 'mid',
    x: 290,
    y: 412,
  },
  {
    name: 'b5-round-windows',
    path: '/assets/bg/buildings/b5-round-windows.png',
    layer: 'mid',
    x: 422,
    y: 514,
  },
  {
    name: 'b6-fire-stairs',
    path: '/assets/bg/buildings/b6-fire-stairs.png',
    layer: 'mid',
    x: 514,
    y: 418,
  },
  {
    name: 'b1-corner-tonglau-glow',
    path: '/assets/bg/buildings/b1-corner-tonglau-glow.png',
    layer: 'mid',
    x: 58,
    y: 552,
  },
  {
    name: 'b2-green-tile-glow',
    path: '/assets/bg/buildings/b2-green-tile-glow.png',
    layer: 'mid',
    x: 92,
    y: 554,
  },
  {
    name: 'b3-narrow-ac-glow',
    path: '/assets/bg/buildings/b3-narrow-ac-glow.png',
    layer: 'mid',
    x: 198,
    y: 552,
  },
  {
    name: 'b4-ghost-ad-glow',
    path: '/assets/bg/buildings/b4-ghost-ad-glow.png',
    layer: 'mid',
    x: 288,
    y: 406,
  },
  {
    name: 'b5-round-windows-glow',
    path: '/assets/bg/buildings/b5-round-windows-glow.png',
    layer: 'mid',
    x: 418,
    y: 592,
  },
  {
    name: 'b6-fire-stairs-glow',
    path: '/assets/bg/buildings/b6-fire-stairs-glow.png',
    layer: 'mid',
    x: 510,
    y: 612,
  },
  { name: 'street', path: '/assets/bg/street.png', layer: 'mid', x: 0, y: 560 },
]
