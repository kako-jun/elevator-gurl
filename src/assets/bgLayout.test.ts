/**
 * 香港夜景背景レイアウト (Issue #66) の整合性テスト。
 *
 * BG_SPRITES は tools/gen_hk_bg.py の生成物。素材ファイルとの
 * ずれ (レイアウトにあるのに PNG がない等) をここで検出する。
 */
import { describe, expect, it } from 'vitest'
import { BG_SPRITES } from './bgLayout'

/** public/assets/bg 配下の実ファイル一覧 (Vite の glob で収集) */
const BG_FILES = import.meta.glob('../../public/assets/bg/**/*.png')

describe('BG_SPRITES (香港夜景背景レイアウト)', () => {
  it('名前が一意である', () => {
    const names = BG_SPRITES.map(e => e.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it('far / mid の両層が存在する', () => {
    expect(BG_SPRITES.some(e => e.layer === 'far')).toBe(true)
    expect(BG_SPRITES.some(e => e.layer === 'mid')).toBe(true)
  })

  it('全エントリの PNG が public 配下に実在する', () => {
    for (const e of BG_SPRITES) {
      expect(e.path.startsWith('/assets/bg/'), e.name).toBe(true)
      expect(`../../public${e.path}` in BG_FILES, e.path).toBe(true)
    }
  })

  it('座標が背景キャンバス (640x904) の範囲内である', () => {
    for (const e of BG_SPRITES) {
      expect(e.x, e.name).toBeGreaterThanOrEqual(0)
      expect(e.x, e.name).toBeLessThan(640)
      expect(e.y, e.name).toBeGreaterThanOrEqual(0)
      expect(e.y, e.name).toBeLessThan(904)
    }
  })

  it('中景の雑居ビル6棟 (b1-b6) とそのグローが揃っている', () => {
    const names = new Set(BG_SPRITES.map(e => e.name))
    for (const stem of [
      'b1-corner-tonglau',
      'b2-green-tile',
      'b3-narrow-ac',
      'b4-ghost-ad',
      'b5-round-windows',
      'b6-fire-stairs',
    ]) {
      expect(names.has(stem), stem).toBe(true)
      expect(names.has(`${stem}-glow`), `${stem}-glow`).toBe(true)
    }
  })

  it('グローは同じ層の全ファサードより後 (描画順) にある', () => {
    const glowIdx = BG_SPRITES.findIndex(e => e.name.endsWith('-glow'))
    const streetIdx = BG_SPRITES.findIndex(e => e.name === 'street')
    const lastBuildingIdx = BG_SPRITES.reduce(
      (acc, e, i) =>
        e.layer === 'mid' && !e.name.endsWith('-glow') && e.name !== 'street'
          ? i
          : acc,
      -1
    )
    expect(glowIdx).toBeGreaterThan(lastBuildingIdx)
    expect(streetIdx).toBeGreaterThan(glowIdx)
  })
})
