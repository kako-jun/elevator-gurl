/**
 * 香港夜景背景レイアウト (Issue #66) の整合性テスト。
 *
 * BG_SPRITES は tools/gen_hk_bg.py の生成物。素材ファイルとの
 * ずれ (レイアウトにあるのに PNG がない等) をここで検出する。
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { BG_SPRITES } from './bgLayout'

/** public/assets/bg 配下の実ファイル一覧 (Vite の glob で収集) */
const BG_FILES = import.meta.glob('../../public/assets/bg/**/*.png')

const PUBLIC_DIR = fileURLToPath(new URL('../../public', import.meta.url))

/** PNG の IHDR から実寸 (幅・高さ) を読む */
function pngSize(path: string): { w: number; h: number } {
  const bytes = readFileSync(`${PUBLIC_DIR}${path}`)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // PNG: 8バイトのシグネチャ + IHDR (長さ4 + 型4) の後に幅・高さ (各4バイト BE)
  return { w: view.getUint32(16), h: view.getUint32(20) }
}

/** パスから期待されるパララックス層 (sky・高層・稜線 = far / 雑居ビル・店舗帯 = mid) */
function expectedLayer(path: string): 'far' | 'mid' {
  return path.includes('/towers/') || path.endsWith('/bg/sky.png')
    ? 'far'
    : 'mid'
}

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

  it('レイアウトにない孤児 PNG が public 配下に存在しない', () => {
    const entryPaths = new Set(BG_SPRITES.map(e => `../../public${e.path}`))
    for (const file of Object.keys(BG_FILES)) {
      expect(entryPaths.has(file), file).toBe(true)
    }
  })

  it('層の付け方がパスと一致する (sky/towers=far, buildings/street=mid)', () => {
    for (const e of BG_SPRITES) {
      expect(e.layer, e.name).toBe(expectedLayer(e.path))
    }
  })

  it('スプライト全体が背景キャンバス (640x904) の範囲に収まる', () => {
    for (const e of BG_SPRITES) {
      expect(e.x, e.name).toBeGreaterThanOrEqual(0)
      expect(e.y, e.name).toBeGreaterThanOrEqual(0)
      expect(e.w, e.name).toBeGreaterThan(0)
      expect(e.h, e.name).toBeGreaterThan(0)
      expect(e.x + e.w, e.name).toBeLessThanOrEqual(640)
      expect(e.y + e.h, e.name).toBeLessThanOrEqual(904)
    }
  })

  it('w/h が実 PNG の寸法と一致する', () => {
    for (const e of BG_SPRITES) {
      expect(pngSize(e.path), e.name).toEqual({ w: e.w, h: e.h })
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

  it('全てのグローが全ファサードより後、店舗帯は全グローより後にある', () => {
    const glowIdxs = BG_SPRITES.flatMap((e, i) =>
      e.name.endsWith('-glow') ? [i] : []
    )
    const facadeIdxs = BG_SPRITES.flatMap((e, i) =>
      e.layer === 'mid' && !e.name.endsWith('-glow') && e.name !== 'street'
        ? [i]
        : []
    )
    const streetIdx = BG_SPRITES.findIndex(e => e.name === 'street')
    expect(glowIdxs.length).toBeGreaterThan(0)
    expect(Math.min(...glowIdxs)).toBeGreaterThan(Math.max(...facadeIdxs))
    expect(streetIdx).toBeGreaterThan(Math.max(...glowIdxs))
  })
})
