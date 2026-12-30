/**
 * PlayScene のユニットテスト。
 *
 * jsdom 環境での Graphics 描画は動かないが、
 * attachInputs のコマンドハンドリングと reset() の動作を確認する。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Container } from 'pixi.js'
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
  INPUT_TIMEOUT_MS,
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
 * PlayScene の state と prevPhase を直接書き換えてから update(0) を呼ぶことで
 * detectPhaseChange → boardingOverlayLines の結果を検証する。
 */
function injectAndUpdate(
  scene: PlayScene,
  state: GameState,
  prevPhase: GameState['elevator']['phase'] | null
): void {
  const s = scene as unknown as {
    state: GameState
    prevPhase: typeof prevPhase
  }
  s.state = state
  s.prevPhase = prevPhase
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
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
    injectAndUpdate(scene, state, 'moving_up')
    const lines = getOverlayLines(scene)
    // 乗車行（↑）は出ないはず（降車行は targetFloor=1 なので 3F では出ない）
    expect(lines.filter(l => l.text.startsWith('↑'))).toHaveLength(0)
  })

  // ── B 群: オーバーレイクリア ──────────────────────────────────────────────

  it('B-1: door_open → 次フェーズへ遷移すると boardingOverlayLines が空になる', () => {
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
    injectAndUpdate(scene, stateOpen, 'moving_down')

    // lines が生成されたことを確認
    expect(getOverlayLines(scene).length).toBeGreaterThan(0)

    // 次フェーズに遷移（door_open → moving_up）
    const stateNext = makeState({
      waitingQueue: [r],
      elevator: {
        phase: 'moving_up',
        currentFloor: 1,
        nextStopFloor: 2,
        doorTimerMs: 0,
      },
    })
    injectAndUpdate(scene, stateNext, 'door_open')

    expect(getOverlayLines(scene)).toEqual([])
  })

  it('B-2: door_open を介さない遷移では boardingOverlayLines は変化しない', () => {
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
    injectAndUpdate(scene, stateOpen, 'moving_down')
    const linesBefore = [...getOverlayLines(scene)]
    expect(linesBefore.length).toBeGreaterThan(0)

    // boarding → input 遷移（door_open を介さない）
    const stateInput = makeState({
      waitingQueue: [],
      elevator: {
        phase: 'input',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: INPUT_TIMEOUT_MS,
      },
    })
    // prevPhase を boarding にして boarding → input 遷移を再現
    const s = scene as unknown as {
      state: GameState
      prevPhase: string | null
      boardingOverlayLines: Array<{ text: string }>
    }
    s.state = stateInput
    s.prevPhase = 'boarding'
    scene.update(0)

    // lines は変化していないはず（クリアも書き換えもされない）
    expect(getOverlayLines(scene)).toEqual(linesBefore)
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
    injectAndUpdate(scene, stateOpen, 'moving_down')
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
    injectAndUpdate(scene, stateOpen, 'moving_down')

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
    injectAndUpdate(scene, stateOpen, 'moving_down')
    const linesBefore = [...getOverlayLines(scene)]
    expect(linesBefore.length).toBeGreaterThan(0)

    // 同じ door_open フェーズを再送（prevPhase も door_open）
    // waitingQueue を変えても lines は書き換わらないはず
    const r2 = makeResident('B', '乙', 3)
    const stateOpenAgain = makeState({
      waitingQueue: [r2, r2, r2, r2], // 変化させる
      elevator: {
        phase: 'door_open',
        currentFloor: 1,
        nextStopFloor: null,
        doorTimerMs: 1200,
      },
    })
    const s = scene as unknown as { state: GameState; prevPhase: string | null }
    s.state = stateOpenAgain
    s.prevPhase = 'door_open' // 同一フェーズ
    scene.update(0)

    expect(getOverlayLines(scene)).toEqual(linesBefore)
  })
})

// ─── PlayScene – クリアコールバック / 二重発火防止 / HUD残額 ──────────────

/** PlayScene の内部状態と _gameOverFired を直接書き換えるヘルパー */
function injectStateAndFire(
  scene: PlayScene,
  state: GameState,
  gameOverFired = false
): void {
  const s = scene as unknown as {
    state: GameState
    prevPhase: GameState['elevator']['phase'] | null
    _gameOverFired: boolean
  }
  s.state = state
  s.prevPhase = state.elevator.phase
  s._gameOverFired = gameOverFired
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

  function injectDoorCloseTransition(
    prevPassengers: Passenger[],
    currentFloor: number
  ): void {
    const s = scene as unknown as {
      state: GameState
      prevPhase: GameState['elevator']['phase'] | null
      prevPassengers: Passenger[]
    }
    s.state = makeState({
      passengers: [],
      elevator: {
        phase: 'moving_up',
        currentFloor,
        nextStopFloor: null,
        doorTimerMs: 0,
      },
    })
    s.prevPhase = 'door_open'
    s.prevPassengers = prevPassengers
    scene.update(0)
  }

  it('H-4: ログが4件になると先頭が shift されて3件以内に収まる', () => {
    // door_open → 次フェーズ遷移を4回重ねて4件積む
    for (let floor = 2; floor <= 5; floor++) {
      const p: Passenger = {
        resident: makeResident(`R${floor}`, `甲${floor}`, floor),
        targetFloor: floor,
        pressedBy: 'player',
      }
      injectDoorCloseTransition([p], floor)
    }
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
    state: GameState
    floorH: number
    worldContainer: { y: number }
    bgFarContainer: { y: number }
    bgMidContainer: { y: number }
    updateCamera: () => void
  }
  const internals = (): CameraInternals => scene as unknown as CameraInternals

  /** スクロール分岐に入る状態にする (MIN_FLOOR_H 52 × 20階 = 1040 > 表示 904) */
  function injectScrollingState(s: CameraInternals): void {
    const state = makeState({ floorCount: 20 })
    state.elevator.currentFloor = 1 // 最下階にいるとカメラが最も上を向く
    s.state = state
    s.floorH = 52
  }

  it('スクロール時は背景レイヤーが係数分だけカメラに追随する', () => {
    const s = internals()
    injectScrollingState(s)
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
    injectScrollingState(s)
    s.updateCamera()
    expect(s.bgMidContainer.y).not.toBe(48)

    s.state = makeState({ floorCount: 8 })
    s.floorH = (952 - 48) / 8
    s.updateCamera()
    expect(s.worldContainer.y).toBe(0)
    expect(s.bgFarContainer.y).toBe(48)
    expect(s.bgMidContainer.y).toBe(48)
  })
})
