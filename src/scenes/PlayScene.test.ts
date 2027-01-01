/**
 * PlayScene のユニットテスト。
 *
 * jsdom 環境での Graphics 描画は動かないが、
 * attachInputs のコマンドハンドリングと reset() の動作を確認する。
 * 任意局面のセットアップは public な PlayScene.initWithState(state) を使う。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Container, Graphics } from 'pixi.js'
import {
  PlayScene,
  bgLayerY,
  BG_FAR_PARALLAX,
  BG_MID_PARALLAX,
} from './PlayScene'
import { KeyboardManager } from '../input/KeyboardManager'
import { TouchManager } from '../input/TouchManager'
import type { GameState, Resident, Passenger } from '../game/types'
import {
  BOARDING_MS,
  TUITION_GOAL,
  buildDoorCloseLogLines as buildLogLinesPure,
  logKindForPressedBy,
} from '../game/logic'

describe('PlayScene', () => {
  let keyboard: KeyboardManager
  let touch: TouchManager
  let scene: PlayScene
  let unsub: () => void
  let onExit: ReturnType<typeof vi.fn>

  beforeEach(() => {
    keyboard = new KeyboardManager()
    keyboard.attach(window)
    touch = new TouchManager()
    scene = new PlayScene()
    onExit = vi.fn()
    unsub = scene.attachInputs(keyboard, touch, onExit)
  })

  afterEach(() => {
    unsub()
    keyboard.detach()
    if (!scene.destroyed) scene.destroy()
  })

  function fire(key: string): void {
    const ev = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    })
    window.dispatchEvent(ev)
  }

  it('Container を継承している', () => {
    expect(scene).toBeInstanceOf(Container)
  })

  it('Escape (cancel) で onExit が発火する', () => {
    fire('Escape')
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('cancel 以外のコマンドでは onExit は発火しない', () => {
    fire('Enter')
    fire(' ')
    fire('ArrowLeft')
    fire('ArrowRight')
    expect(onExit).not.toHaveBeenCalled()
  })

  it('attachInputs の戻り値で unsubscribe できる', () => {
    unsub()
    fire('Escape')
    expect(onExit).not.toHaveBeenCalled()
  })

  it('reset() を呼んでも Container は破棄されない', () => {
    scene.reset()
    expect(scene.destroyed).toBe(false)
  })
})

// ─── initWithState のテスト (Issue #2) ───────────────────────────────────────

describe('PlayScene – initWithState (Issue #2)', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  it('任意 state の money / score がそのまま反映される', () => {
    scene.initWithState(makeState({ money: 500, score: 1234 }))
    expect(scene.getMoney()).toBe(500)
    expect(scene.getScore()).toBe(1234)
  })

  it('任意 state から update() を回してゲームを進められる（再開）', () => {
    const r = makeResident('A', '甲', 2)
    scene.initWithState(
      makeState({
        waitingQueue: [r],
        elevator: {
          phase: 'boarding',
          currentFloor: 1,
          nextStopFloor: null,
          doorTimerMs: BOARDING_MS,
        },
      })
    )
    // boarding 満了 → 待機客が乗り込み input フェーズへ進む
    scene.update(BOARDING_MS)
    expect(scene.getMoney()).toBeGreaterThan(0)
    const phaseText = (scene as unknown as { phaseText: { text: string } })
      .phaseText.text
    expect(phaseText).toBe('行き先を押せ')
  })

  it('floorCount の異なる state では違法建築ログが出ない（prevFloorCount 同期）', () => {
    scene.initWithState(makeState({ floorCount: 12 }))
    scene.update(0)
    expect(scene.getLogLines()).toEqual([])
  })

  it('door_open 局面から再開すると乗降オーバーレイが復元表示される', () => {
    const r = makeResident('A', '甲', 2)
    scene.initWithState(
      makeState({
        waitingQueue: [r],
        elevator: {
          phase: 'door_open',
          currentFloor: 1,
          nextStopFloor: null,
          doorTimerMs: 1200,
        },
      })
    )
    scene.update(0)
    expect(getOverlayLines(scene).some(l => l.text === '↑ 甲')).toBe(true)
  })

  it('ゲームオーバー局面で初期化し直すとコールバックが再び発火する', () => {
    const onGameOver = vi.fn()
    scene.setGameOverCallback(onGameOver)
    const over = makeState({ isGameOver: true, isClear: false })

    scene.initWithState(over)
    scene.update(0)
    expect(onGameOver).toHaveBeenCalledTimes(1)

    // 別セッションとして同じ局面から起動し直したら再度発火する
    scene.initWithState(over)
    scene.update(0)
    expect(onGameOver).toHaveBeenCalledTimes(2)
  })

  it('汚れたセッションから initWithState すると前セッションの一時表示がクリアされ新しい state が効く', () => {
    type Internals = {
      phaseText: { text: string }
      boardingOverlayGfx: Graphics
      logGfx: Graphics
      timerGfx: Graphics
      boardingOverlayTexts: Array<{ visible: boolean }>
      logTextPool: Array<{ visible: boolean }>
      waitingTextPool: Array<{ visible: boolean }>
      waitingSpritePool: Array<{ visible: boolean }>
    }
    const s = scene as unknown as Internals
    const gfxInstructions = (g: Graphics): number =>
      (g as unknown as { context: { instructions: unknown[] } }).context
        .instructions.length

    // ランダムイベント (Math.random 依存) を止めて遷移を決定論化する
    vi.spyOn(Math, 'random').mockReturnValue(0.99)

    // 1セッション目を同じシーンで進める: 3F で客を降ろして降車ログを
    // 積み、1F へ戻って input フェーズ（タイマーバー描画中）まで進める
    const alighting = makeResident('A', '甲', 3)
    const waiting = makeResident('W', '待', 5)
    scene.initWithState(
      makeState({
        waitingQueue: [waiting],
        passengers: [
          { resident: alighting, targetFloor: 3, pressedBy: 'player' },
        ],
        elevator: {
          phase: 'door_open',
          currentFloor: 3,
          nextStopFloor: null,
          doorTimerMs: 1200,
        },
      })
    )
    scene.update(0) // door_open: 乗降オーバーレイを描画する
    scene.update(1200) // 閉扉: 降車ログが積まれる
    for (let i = 0; i < 300 && s.phaseText.text !== '行き先を押せ'; i++) {
      scene.update(100)
    }

    // 前セッションの一時表示が残っている（汚れた状態）ことを確認する
    expect(s.phaseText.text).toBe('行き先を押せ')
    expect(scene.getLogLines().map(l => l.text)).toEqual(['3F: 甲 ↓'])
    expect(s.logTextPool.some(t => t.visible)).toBe(true)
    expect(gfxInstructions(s.timerGfx)).toBeGreaterThan(0)

    vi.restoreAllMocks()
    const clearSpies = [
      vi.spyOn(s.boardingOverlayGfx, 'clear'),
      vi.spyOn(s.logGfx, 'clear'),
      vi.spyOn(s.timerGfx, 'clear'),
    ]

    // 同じシーンへ新しい state で initWithState する（update はまだ回さない）
    scene.initWithState(makeState({ money: 777, score: 555 }))

    // ログ・オーバーレイ等の前セッションの一時表示がクリアされている
    expect(scene.getLogLines()).toEqual([])
    expect(getOverlayLines(scene)).toEqual([])
    expect(s.logTextPool.every(t => !t.visible)).toBe(true)
    expect(s.boardingOverlayTexts.every(t => !t.visible)).toBe(true)
    expect(s.waitingTextPool.every(t => !t.visible)).toBe(true)
    expect(s.waitingSpritePool.every(sp => !sp.visible)).toBe(true)
    // 描画済み Graphics も init 時点で消えている（次の update を待たない）
    for (const spy of clearSpies) {
      expect(spy).toHaveBeenCalled()
    }
    expect(gfxInstructions(s.timerGfx)).toBe(0)
    expect(gfxInstructions(s.boardingOverlayGfx)).toBe(0)
    expect(gfxInstructions(s.logGfx)).toBe(0)

    // 新しい state が効いている
    expect(scene.getMoney()).toBe(777)
    expect(scene.getScore()).toBe(555)

    vi.restoreAllMocks()
  })

  it('reset() は initWithState(createInitialState()) と同じ初期状態に戻る', () => {
    scene.initWithState(makeState({ money: 500, mistakes: 3 }))
    scene.reset()
    expect(scene.getMoney()).toBe(0)
    expect(scene.getScore()).toBe(0)
    expect(scene.destroyed).toBe(false)
  })
})

// ─── boardingOverlayLines のテスト ───────────────────────────────────────────

/** テスト用住民ファクトリ */
function makeResident(name: string, nameZh: string, floor: number): Resident {
  return { name, nameZh, floor }
}

/** テスト用 GameState を構築するヘルパー */
function makeState(overrides: Partial<GameState>): GameState {
  const base: GameState = {
    residents: [],
    waitingQueue: [],
    passengers: [],
    elevator: {
      phase: 'boarding',
      currentFloor: 1,
      nextStopFloor: null,
      doorTimerMs: BOARDING_MS,
    },
    score: 0,
    mistakes: 0,
    totalTrips: 0,
    isGameOver: false,
    isClear: false,
    money: 0,
    gameTimeMinutes: 420,
    weather: 'clear',
    floorCount: 8,
    pendingEvent: null,
  }
  return { ...base, ...overrides }
}

/**
 * initWithState(state) で任意局面から起動し、update(0) を呼ぶことで
 * detectPhaseChange → boardingOverlayLines の結果を検証する。
 * initWithState は prevPhase を null に戻すため、現在フェーズへの
 * 遷移として検知され、door_open 局面ではオーバーレイが生成される。
 */
function injectAndUpdate(scene: PlayScene, state: GameState): void {
  scene.initWithState(state)
  scene.update(0)
}

function getOverlayLines(scene: PlayScene): Array<{ text: string }> {
  return (scene as unknown as { boardingOverlayLines: Array<{ text: string }> })
    .boardingOverlayLines
}

describe('PlayScene – boardingOverlayLines (A/B/D/E 群)', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  // ── A 群: オーバーレイ内容構築 ────────────────────────────────────────────

  it('A-1: 1F・waitingQueue あり → door_open 遷移で ↑nameZh 行が生成される', () => {
    const r1 = makeResident('A', '甲', 2)
    const r2 = makeResident('B', '乙', 3)
    const state = makeState({
      waitingQueue: [r1, r2],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    expect(lines.some(l => l.text === '↑ 甲')).toBe(true)
    expect(lines.some(l => l.text === '↑ 乙')).toBe(true)
  })

  it('A-2: 1F・waitingQueue=3人ちょうど → 「...他N人」行が生成されない', () => {
    const queue = [
      makeResident('A', '甲', 2),
      makeResident('B', '乙', 3),
      makeResident('C', '丙', 4),
    ]
    const state = makeState({
      waitingQueue: queue,
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    expect(lines.length).toBe(3)
    expect(lines.every(l => !l.text.startsWith('...'))).toBe(true)
  })

  it('A-3: 1F・waitingQueue=4人 → 「...他1人」行が末尾に追加される', () => {
    const queue = [
      makeResident('A', '甲', 2),
      makeResident('B', '乙', 3),
      makeResident('C', '丙', 4),
      makeResident('D', '丁', 5),
    ]
    const state = makeState({
      waitingQueue: queue,
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    expect(lines.length).toBe(4)
    expect(lines[3].text).toBe('...他1人')
  })

  it('A-4: 1F・waitingQueue=0人 → boardingOverlayLines が空配列になる', () => {
    const state = makeState({
      waitingQueue: [],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    expect(getOverlayLines(scene)).toEqual([])
  })

  it('A-5: 上階・降車のみ → ↓nameZh 行が生成される', () => {
    const r = makeResident('A', '甲', 3)
    const passenger: Passenger = {
      resident: r,
      targetFloor: 3,
      pressedBy: 'player',
    }
    const state = makeState({
      passengers: [passenger],
      elevator: {
        phase: 'door_open',
        currentFloor: 3,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    expect(lines.some(l => l.text === '↓ 甲')).toBe(true)
  })

  it('A-6: 上階・乗車のみ → ↑nameZh (NF) 行が生成される', () => {
    const r = makeResident('A', '甲', 3)
    const state = makeState({
      residents: [r],
      passengers: [], // 乗客なし
      elevator: {
        phase: 'door_open',
        currentFloor: 3,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    expect(lines.some(l => l.text === '↑ 甲 (3F)')).toBe(true)
  })

  it('A-7: 上階・降車+乗車同時 → 降車行が先、乗車行が後', () => {
    const rAlighting = makeResident('Alighting', '降甲', 3)
    const rBoarding = makeResident('Boarding', '乗乙', 3)
    const passenger: Passenger = {
      resident: rAlighting,
      targetFloor: 3,
      pressedBy: 'player',
    }
    const state = makeState({
      residents: [rAlighting, rBoarding],
      passengers: [passenger],
      elevator: {
        phase: 'door_open',
        currentFloor: 3,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    const downIdx = lines.findIndex(l => l.text.startsWith('↓'))
    const upIdx = lines.findIndex(l => l.text.startsWith('↑'))
    expect(downIdx).toBeGreaterThanOrEqual(0)
    expect(upIdx).toBeGreaterThanOrEqual(0)
    expect(downIdx).toBeLessThan(upIdx)
  })

  it('A-8: 上階・降車なし乗車なし → boardingOverlayLines が空になる', () => {
    const state = makeState({
      residents: [],
      passengers: [],
      elevator: {
        phase: 'door_open',
        currentFloor: 3,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    expect(getOverlayLines(scene)).toEqual([])
  })

  it('A-9: すでに passengers にいる住民は boarding 行に追加されない', () => {
    const r = makeResident('A', '甲', 3)
    // 同じ住民が passengers にいる
    const passenger: Passenger = {
      resident: r,
      targetFloor: 1,
      pressedBy: 'auto',
    }
    const state = makeState({
      residents: [r],
      passengers: [passenger],
      elevator: {
        phase: 'door_open',
        currentFloor: 3,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, state)
    const lines = getOverlayLines(scene)
    // 乗車行（↑）は出ないはず（降車行は targetFloor=1 なので 3F では出ない）
    expect(lines.filter(l => l.text.startsWith('↑'))).toHaveLength(0)
  })

  // ── B 群: オーバーレイクリア ──────────────────────────────────────────────

  it('B-1: door_open → 次フェーズへ遷移すると boardingOverlayLines が空になる', () => {
    // まず door_open で lines を生成する
    const r = makeResident('A', '甲', 2)
    const stateOpen = makeState({
      residents: [r],
      waitingQueue: [r],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, stateOpen)

    // lines が生成されたことを確認
    expect(getOverlayLines(scene).length).toBeGreaterThan(0)

    // 扉タイマーを満了させて実際に次フェーズへ遷移させる
    scene.update(1200)

    expect(getOverlayLines(scene)).toEqual([])
  })

  it('B-2: door_open を介さない boarding → input 遷移では boardingOverlayLines は生成されず空のまま', () => {
    // boarding 局面から起動（door_open を介さない）
    const r = makeResident('A', '甲', 2)
    const stateBoarding = makeState({
      waitingQueue: [r],
      elevator: {
        phase: 'boarding',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: BOARDING_MS,
      },
    })
    injectAndUpdate(scene, stateBoarding)
    expect(getOverlayLines(scene)).toEqual([])

    // boarding タイマー満了で input へ遷移しても lines は生成されない
    scene.update(BOARDING_MS)
    expect(getOverlayLines(scene)).toEqual([])
  })

  // ── D 群: リセット後の残留 ────────────────────────────────────────────────

  it('D-2: reset() 後に boardingOverlayLines が空配列になる', () => {
    // まず door_open で lines を生成する
    const r = makeResident('A', '甲', 2)
    const stateOpen = makeState({
      waitingQueue: [r],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, stateOpen)
    expect(getOverlayLines(scene).length).toBeGreaterThan(0)

    scene.reset()
    expect(getOverlayLines(scene)).toEqual([])
  })

  it('D-1: reset() 後に update() しても boardingOverlayLines が残留しない', () => {
    // lines を生成
    const r = makeResident('A', '甲', 2)
    const stateOpen = makeState({
      waitingQueue: [r],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, stateOpen)

    scene.reset()
    // reset 後の update（初期 boarding フェーズ）
    scene.update(0)
    expect(getOverlayLines(scene)).toEqual([])
  })

  // ── E 群: 同一フェーズ連続ガード ────────────────────────────────────────

  it('E-1: prevPhase === phase のとき boardingOverlayLines が書き換わらない', () => {
    // まず door_open で lines を生成する
    const r = makeResident('A', '甲', 2)
    const stateOpen = makeState({
      waitingQueue: [r],
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    injectAndUpdate(scene, stateOpen)
    const linesBefore = [...getOverlayLines(scene)]
    expect(linesBefore.length).toBeGreaterThan(0)

    // 同じ door_open フェーズのまま再度 update しても lines は書き換わらない
    scene.update(0)

    expect(getOverlayLines(scene)).toEqual(linesBefore)
  })
})

// ─── PlayScene – クリアコールバック / 二重発火防止 / HUD残額 ──────────────

/** initWithState(state) で任意局面から起動し、update(0) でコールバック発火を検証する */
function injectStateAndFire(scene: PlayScene, state: GameState): void {
  scene.initWithState(state)
  scene.update(0)
}

function getHudText(scene: PlayScene): string {
  return (scene as unknown as { hudText: { text: string } }).hudText.text
}

describe('PlayScene – クリアコールバック', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  it('F-1: isClear=true で update() するとクリアコールバックが呼ばれる', () => {
    const onClear = vi.fn()
    const onGameOver = vi.fn()
    scene.setGameOverCallback(onGameOver)
    scene.setClearCallback(onClear)

    const state = makeState({
      isGameOver: true,
      isClear: true,
      money: TUITION_GOAL,
    })
    injectStateAndFire(scene, state)

    expect(onClear).toHaveBeenCalledTimes(1)
    expect(onGameOver).not.toHaveBeenCalled()
  })

  it('F-2: isClear=false で isGameOver=true のとき gameOver コールバックが呼ばれる', () => {
    const onClear = vi.fn()
    const onGameOver = vi.fn()
    scene.setGameOverCallback(onGameOver)
    scene.setClearCallback(onClear)

    const state = makeState({ isGameOver: true, isClear: false })
    injectStateAndFire(scene, state)

    expect(onGameOver).toHaveBeenCalledTimes(1)
    expect(onClear).not.toHaveBeenCalled()
  })

  it('F-3: クリアコールバックは2回 update() しても1回しか呼ばれない（二重発火防止）', () => {
    const onClear = vi.fn()
    scene.setClearCallback(onClear)

    const state = makeState({
      isGameOver: true,
      isClear: true,
      money: TUITION_GOAL,
    })
    // 1回目
    injectStateAndFire(scene, state)
    // 2回目（_gameOverFired は既に true になっている）
    scene.update(0)

    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('F-4: クリアコールバックは money / score / mistakes を引数で受け取る', () => {
    const onClear = vi.fn()
    scene.setClearCallback(onClear)

    const state = makeState({
      isGameOver: true,
      isClear: true,
      money: TUITION_GOAL + 100,
      score: 42,
      mistakes: 3,
    })
    injectStateAndFire(scene, state)

    expect(onClear).toHaveBeenCalledWith(TUITION_GOAL + 100, 42, 3)
  })
})

describe('PlayScene – HUD 残額表示', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  it('G-1: money=0 のとき HUD に 残¥TUITION_GOAL が表示される', () => {
    const state = makeState({ money: 0 })
    injectStateAndFire(scene, state)
    expect(getHudText(scene)).toContain(`残¥${TUITION_GOAL}`)
  })

  it('G-2: money=TUITION_GOAL-1 のとき HUD に 残¥1 が表示される', () => {
    const state = makeState({ money: TUITION_GOAL - 1 })
    injectStateAndFire(scene, state)
    expect(getHudText(scene)).toContain('残¥1')
  })

  it('G-3: money=TUITION_GOAL のとき HUD に 残¥0 が表示される（負にならない）', () => {
    const state = makeState({
      money: TUITION_GOAL,
      isGameOver: true,
      isClear: true,
    })
    injectStateAndFire(scene, state)
    expect(getHudText(scene)).toContain('残¥0')
    expect(getHudText(scene)).not.toMatch(/残¥-\d/)
  })

  it('G-4: money が TUITION_GOAL を超えても残額は 0（負にならない）', () => {
    const state = makeState({
      money: TUITION_GOAL + 500,
      isGameOver: true,
      isClear: true,
    })
    injectStateAndFire(scene, state)
    expect(getHudText(scene)).toContain('残¥0')
    expect(getHudText(scene)).not.toMatch(/残¥-\d/)
  })
})

// ─── H 群: ログ kind（FF14風カラー判定）── 純粋関数で検証する ─────
// 以前は PlayScene の private（prevPassengers / prevPhase）を書き換えて
// door_open 終了遷移を再現していたが、ログ生成・kind 判定は
// src/game/logic.ts の純粋関数へ切り出したため、private 破りなしで検証できる。

describe('ログ kind（純粋関数 buildDoorCloseLogLines / logKindForPressedBy）', () => {
  function makePassengerPure(
    name: string,
    nameZh: string,
    floor: number,
    targetFloor: number,
    pressedBy: Passenger['pressedBy']
  ): Passenger {
    return {
      resident: makeResident(name, nameZh, floor),
      targetFloor,
      pressedBy,
    }
  }

  it('H-1: pressedBy=player の客が降りると kind が correct になる', () => {
    const p = makePassengerPure('A', '甲', 3, 3, 'player')
    const lines = buildLogLinesPure({
      prevPassengers: [p],
      passengers: [],
      currentFloor: 3,
    })
    expect(lines).toEqual([{ text: '3F: 甲 ↓', kind: 'correct' }])
  })

  it('H-2: pressedBy=self の客が降りると kind が miss になる', () => {
    const p = makePassengerPure('B', '乙', 4, 4, 'self')
    const lines = buildLogLinesPure({
      prevPassengers: [p],
      passengers: [],
      currentFloor: 4,
    })
    expect(lines).toEqual([{ text: '4F: 乙 ↓', kind: 'miss' }])
  })

  it('H-2b: pressedBy=child の客が降りると kind が miss になる', () => {
    expect(logKindForPressedBy('child')).toBe('miss')
  })

  it('H-3: pressedBy=auto の客が降りると kind が normal になる', () => {
    const p = makePassengerPure('C', '丙', 2, 1, 'auto')
    const lines = buildLogLinesPure({
      prevPassengers: [p],
      passengers: [],
      currentFloor: 1,
    })
    expect(lines).toEqual([{ text: '1F: 丙 ↓', kind: 'normal' }])
  })

  it('H-3b: auto 客が乗ってくると「↑1F」normal ログになる', () => {
    const p = makePassengerPure('C', '丙', 2, 1, 'auto')
    const lines = buildLogLinesPure({
      prevPassengers: [],
      passengers: [p],
      currentFloor: 2,
    })
    expect(lines).toEqual([{ text: '2F: 丙 ↑1F', kind: 'normal' }])
  })

  it('H-5: 複数客が降りても生成順は prevPassengers の順序を保つ', () => {
    const prev = [2, 3, 4, 5].map(f =>
      makePassengerPure(`R${f}`, `甲${f}`, f, f, 'player')
    )
    const lines = buildLogLinesPure({
      prevPassengers: prev,
      passengers: [],
      currentFloor: 3,
    })
    expect(lines.map(l => l.text)).toEqual([
      '3F: 甲2 ↓',
      '3F: 甲3 ↓',
      '3F: 甲4 ↓',
      '3F: 甲5 ↓',
    ])
  })
})

// ─── H-4 相当: ログ上限（PlayScene.addLog の shift）統合テスト ───────────
// 上限処理は純粋関数側ではなく PlayScene 側（addLog / getLogLines）の
// 振る舞いのため、door_open 終了遷移を再現して PlayScene 経由で検証する。

describe('PlayScene – ログ上限', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  it('H-4: ログが4件になると先頭が shift されて3件以内に収まる', () => {
    // 2F〜5F にそれぞれ降りる客を乗せ、上昇しながら各階で実際に
    // 扉を開閉させて4件の降車ログを積む（initWithState は1回だけ。
    // 再初期化するとログもクリアされるため、1セッション内で積む）。
    // ランダムイベント (Math.random 依存) を止めてログ生成を決定論化する。
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const passengers: Passenger[] = [2, 3, 4, 5].map(floor => ({
      resident: makeResident(`R${floor}`, `甲${floor}`, 8),
      targetFloor: floor,
      pressedBy: 'player',
    }))
    scene.initWithState(
      makeState({
        residents: [makeResident('Dummy', '丙', 8)],
        passengers,
        elevator: {
          phase: 'moving_up',
          currentFloor: 1,
          nextStopFloor: 2,
          doorTimerMs: 0,
        },
      })
    )
    for (let floor = 2; floor <= 5; floor++) {
      scene.update(500) // 1階分上昇して目標階に到着 → door_open
      scene.update(1200) // 扉タイマー満了 → 閉扉して降車ログ生成
    }
    vi.restoreAllMocks()
    const logs = scene.getLogLines()
    expect(logs.length).toBe(3)
    // 最も古い1件（2F）が shift で落ち、残りが生成順に残る
    expect(logs.map(l => l.text)).toEqual([
      '3F: 甲3 ↓',
      '4F: 甲4 ↓',
      '5F: 甲5 ↓',
    ])
  })
})

describe('香港夜景背景のパララックス (Issue #66)', () => {
  it('係数は 遠景 0.3 / 中景 0.6 で、遠景のほうが小さい', () => {
    expect(BG_FAR_PARALLAX).toBe(0.3)
    expect(BG_MID_PARALLAX).toBe(0.6)
    expect(BG_FAR_PARALLAX).toBeLessThan(BG_MID_PARALLAX)
  })

  it('カメラが動いていない (worldY=0) ときは BUILDING_TOP (48) に一致する', () => {
    expect(bgLayerY(0, BG_FAR_PARALLAX)).toBe(48)
    expect(bgLayerY(0, BG_MID_PARALLAX)).toBe(48)
  })

  it('カメラ移動量の係数分だけ追随し、遠景ほど遅れる', () => {
    // worldY = -200 (カメラが 200px 上を見ている) のとき
    expect(bgLayerY(-200, BG_FAR_PARALLAX)).toBe(48 - 60)
    expect(bgLayerY(-200, BG_MID_PARALLAX)).toBe(48 - 120)
    // 遠景の移動量 < 中景の移動量 < カメラの移動量
    expect(Math.abs(bgLayerY(-200, BG_FAR_PARALLAX) - 48)).toBeLessThan(
      Math.abs(bgLayerY(-200, BG_MID_PARALLAX) - 48)
    )
    expect(Math.abs(bgLayerY(-200, BG_MID_PARALLAX) - 48)).toBeLessThan(200)
  })
})

describe('PlayScene – カメラと背景パララックスの結合 (Issue #66)', () => {
  let scene: PlayScene

  beforeEach(() => {
    scene = new PlayScene()
  })

  afterEach(() => {
    if (!scene.destroyed) scene.destroy()
  })

  type CameraInternals = {
    worldContainer: { y: number }
    bgFarContainer: { y: number }
    bgMidContainer: { y: number }
    updateCamera: () => void
  }
  const internals = (): CameraInternals => scene as unknown as CameraInternals

  /** スクロール分岐に入る状態にする (MIN_FLOOR_H 52 × 20階 = 1040 > 表示 904) */
  function injectScrollingState(): void {
    const state = makeState({ floorCount: 20 })
    state.elevator.currentFloor = 1 // 最下階にいるとカメラが最も上を向く
    // initWithState が floorCount から floorH (52) を再構築する
    scene.initWithState(state)
  }

  it('スクロール時は背景レイヤーが係数分だけカメラに追随する', () => {
    const s = internals()
    injectScrollingState()
    s.updateCamera()
    expect(s.worldContainer.y).toBeLessThan(0)
    expect(s.bgFarContainer.y).toBe(
      bgLayerY(s.worldContainer.y, BG_FAR_PARALLAX)
    )
    expect(s.bgMidContainer.y).toBe(
      bgLayerY(s.worldContainer.y, BG_MID_PARALLAX)
    )
    // 実際に動いていること (基準位置 48 のままではない)
    expect(s.bgFarContainer.y).not.toBe(48)
    expect(s.bgMidContainer.y).not.toBe(48)
  })

  it('全景に収まる階数に戻ると背景レイヤーも基準位置に戻る', () => {
    const s = internals()
    injectScrollingState()
    s.updateCamera()
    expect(s.bgMidContainer.y).not.toBe(48)

    scene.initWithState(makeState({ floorCount: 8 }))
    s.updateCamera()
    expect(s.worldContainer.y).toBe(0)
    expect(s.bgFarContainer.y).toBe(48)
    expect(s.bgMidContainer.y).toBe(48)
  })
})
