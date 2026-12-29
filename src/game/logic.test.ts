/**
 * ゲームロジックのユニットテスト。
 *
 * PixiJS 非依存なので jsdom なしで動く。
 */
import { describe, expect, it } from 'vitest'

import {
  createInitialState,
  buildWaitingQueue,
  boardPassengers,
  playerPressFloor,
  finalizeInput,
  updateElevator,
  floorToY,
  timeOfDay,
  tryRandomEvent,
  buildBoardingOverlayLines,
  buildDoorCloseLogLines,
  logKindForPressedBy,
  type Rng,
  BOARDING_MS,
  DOOR_OPEN_MS,
  MINUTES_PER_TRIP,
  WAGE_PER_TRIP,
  TUITION_GOAL,
  MAX_MISTAKES,
} from './logic'
import { FLOOR_COUNT, FLOOR_COUNT_MAX } from './types'
import type { GameState, Passenger, Resident } from './types'

// ─── テストヘルパー ───────────────────────────────────────────

/** input フェーズに遷移した最小ステートを作る */
function inputState(): GameState {
  return boardPassengers(createInitialState())
}

/** 指定 passengers を持つ input フェーズのステートを作る */
function stateWithPassengers(passengers: Passenger[]): GameState {
  return { ...inputState(), passengers }
}

const RESIDENT_NORMAL: Resident = {
  name: 'Test Normal',
  nameZh: '正常',
  floor: 3,
}
const RESIDENT_ELDER: Resident = {
  name: 'Test Elder',
  nameZh: '老人',
  floor: 3,
  type: 'elder',
}
const RESIDENT_CHILD: Resident = {
  name: 'Test Child',
  nameZh: '子供',
  floor: 3,
  type: 'child',
}

/** 固定値を返す rng */
function constRng(value: number): Rng {
  return () => value
}

/** 呼び出しごとに列の値を順に返す rng（尽きたら最後の値を繰り返す） */
function seqRng(values: number[]): Rng {
  let i = 0
  return () => values[Math.min(i++, values.length - 1)]
}

/** mulberry32: seed から決定的な rng を作る */
function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// ─── timeOfDay ───────────────────────────────────────────────

describe('timeOfDay', () => {
  it.each([
    [0, 'midnight'],
    [299, 'midnight'],
    [300, 'dawn'],
    [419, 'dawn'],
    [420, 'morning'],
    [659, 'morning'],
    [660, 'noon'],
    [899, 'noon'],
    [900, 'evening'],
    [1139, 'evening'],
    [1140, 'night'],
    [1439, 'night'],
    [1440, 'midnight'], // 防御ガード（% 1440 で通常は到達しないが関数単独テスト）
  ])('timeOfDay(%i) === %s', (minutes, expected) => {
    expect(timeOfDay(minutes)).toBe(expected)
  })
})

// ─── boardPassengers 時刻進行 ─────────────────────────────────

describe('boardPassengers 時刻進行', () => {
  it('gameTimeMinutes が MINUTES_PER_TRIP 分進む', () => {
    const initial = createInitialState()
    const next = boardPassengers(initial)
    expect(next.gameTimeMinutes).toBe(
      (initial.gameTimeMinutes + MINUTES_PER_TRIP) % 1440
    )
  })

  it('gameTimeMinutes が 1440 でラップアラウンドする', () => {
    const state = { ...createInitialState(), gameTimeMinutes: 1430 }
    const next = boardPassengers(state)
    expect(next.gameTimeMinutes).toBe((1430 + MINUTES_PER_TRIP) % 1440)
  })
})

// ─── floorToY ────────────────────────────────────────────────

describe('floorToY', () => {
  it('1階は建物下端になる', () => {
    const top = 48
    const fh = 10
    expect(floorToY(1, top, fh, FLOOR_COUNT)).toBe(top + (FLOOR_COUNT - 1) * fh)
  })

  it('最上階は建物上端になる', () => {
    const top = 48
    const fh = 10
    expect(floorToY(FLOOR_COUNT, top, fh, FLOOR_COUNT)).toBe(top)
  })
})

// ─── createInitialState ──────────────────────────────────────

describe('createInitialState', () => {
  it('初期フェーズは boarding', () => {
    const state = createInitialState()
    expect(state.elevator.phase).toBe('boarding')
  })

  it('初期エレベータは1階', () => {
    const state = createInitialState()
    expect(state.elevator.currentFloor).toBe(1)
  })

  it('初期乗客は0人', () => {
    const state = createInitialState()
    expect(state.passengers).toHaveLength(0)
  })

  it('スコア・ミスは0', () => {
    const state = createInitialState()
    expect(state.score).toBe(0)
    expect(state.mistakes).toBe(0)
  })

  it('money の初期値は 0', () => {
    expect(createInitialState().money).toBe(0)
  })
})

// ─── boardPassengers ────────────────────────────────────────

describe('boardPassengers', () => {
  it('フェーズが input に遷移する', () => {
    const state = createInitialState()
    const next = boardPassengers(state)
    expect(next.elevator.phase).toBe('input')
  })

  it('乗客が乗り込む', () => {
    const state = createInitialState()
    const next = boardPassengers(state)
    expect(next.passengers.length).toBeGreaterThan(0)
  })

  it('乗客の pressedBy は全員 null（未入力）', () => {
    const state = createInitialState()
    const next = boardPassengers(state)
    expect(next.passengers.every(p => p.pressedBy === null)).toBe(true)
  })

  it('totalTrips が1増える', () => {
    const state = createInitialState()
    const next = boardPassengers(state)
    expect(next.totalTrips).toBe(1)
  })
})

// ─── playerPressFloor ────────────────────────────────────────

describe('playerPressFloor', () => {
  it('input フェーズ以外では何も変わらない', () => {
    const state = createInitialState() // boarding フェーズ
    const next = playerPressFloor(state, 3)
    expect(next).toBe(state)
  })

  it('正しい階を押すと pressedBy が player になる', () => {
    const state = boardPassengers(createInitialState())
    // 乗客が向かう階を取得
    const targetFloor = state.passengers[0]!.targetFloor
    const next = playerPressFloor(state, targetFloor)
    const pressed = next.passengers.find(
      p => p.targetFloor === targetFloor && p.pressedBy === 'player'
    )
    expect(pressed).toBeDefined()
  })

  it('乗客がいない階を押しても状態は変わらない', () => {
    const state = boardPassengers(createInitialState())
    // 乗客が向かわない階を探す
    const usedFloors = new Set(state.passengers.map(p => p.targetFloor))
    let emptyFloor = 2
    while (usedFloors.has(emptyFloor) && emptyFloor <= FLOOR_COUNT) emptyFloor++
    if (emptyFloor > FLOOR_COUNT) return // 全階埋まっている場合はスキップ
    const next = playerPressFloor(state, emptyFloor)
    expect(next.passengers).toEqual(state.passengers)
  })
})

// ─── finalizeInput ──────────────────────────────────────────

describe('finalizeInput', () => {
  it('未入力の客は pressedBy が self になる', () => {
    const state = boardPassengers(createInitialState())
    // 何も押さずに finalizeInput
    const next = finalizeInput(state)
    const selfPressed = next.passengers.filter(p => p.pressedBy === 'self')
    expect(selfPressed.length).toBeGreaterThan(0)
  })

  it('フェーズが moving_up に遷移する', () => {
    const state = boardPassengers(createInitialState())
    const next = finalizeInput(state)
    expect(next.elevator.phase).toBe('moving_up')
  })

  it('ミス数が増える', () => {
    const state = boardPassengers(createInitialState())
    const next = finalizeInput(state)
    expect(next.mistakes).toBeGreaterThan(0)
  })
})

// ─── updateElevator ─────────────────────────────────────────

describe('updateElevator', () => {
  it('boarding タイマーが進む', () => {
    const state = createInitialState()
    const next = updateElevator(state, 100)
    expect(next.elevator.doorTimerMs).toBeLessThan(state.elevator.doorTimerMs)
  })

  it('boarding タイマーが切れると input フェーズになる', () => {
    const state = createInitialState()
    const next = updateElevator(state, BOARDING_MS + 1)
    expect(next.elevator.phase).toBe('input')
  })

  it('moving_up 中はエレベータが上昇する', () => {
    let state = boardPassengers(createInitialState())
    state = finalizeInput(state)
    expect(state.elevator.phase).toBe('moving_up')
    // finalizeInput でゲームオーバーになっていると updateElevator が早期リターンするため
    // isGameOver=false を明示してエレベータの物理動作だけを検証する
    state = { ...state, isGameOver: false }
    const next = updateElevator(state, 200)
    expect(next.elevator.currentFloor).toBeGreaterThan(1)
  })

  it('door_open タイマーが切れると次のフェーズに遷移する', () => {
    let state = boardPassengers(createInitialState())
    state = finalizeInput(state)
    // 目的階まで一気に移動させる
    const target = state.elevator.nextStopFloor!
    state = {
      ...state,
      isGameOver: false, // finalizeInput でゲームオーバーになっている場合に備えてリセット
      elevator: {
        ...state.elevator,
        phase: 'door_open',
        currentFloor: target,
        doorTimerMs: DOOR_OPEN_MS,
      },
    }
    const next = updateElevator(state, DOOR_OPEN_MS + 1)
    expect(['moving_up', 'moving_down']).toContain(next.elevator.phase)
  })

  it('isGameOver=true の場合 updateElevator は状態を変えずに早期リターンする', () => {
    const state = { ...createInitialState(), isGameOver: true }
    const next = updateElevator(state, 10000)
    expect(next).toBe(state)
  })
})

// ─── boardPassengers / money（固定給） ────────────────────────

describe('boardPassengers / money', () => {
  it('boardPassengers で money が WAGE_PER_TRIP 増える', () => {
    const state = createInitialState()
    const next = boardPassengers(state)
    expect(next.money).toBe(state.money + WAGE_PER_TRIP)
  })
})

// ─── createInitialState / isClear ────────────────────────────

describe('createInitialState / isClear', () => {
  it('初期状態で isClear は false', () => {
    expect(createInitialState().isClear).toBe(false)
  })
})

// ─── boardPassengers / isClear 境界値 ───────────────────────

describe('boardPassengers / isClear 境界値', () => {
  /** money を指定値にセットした初期状態を作るヘルパー */
  function stateWithMoney(money: number) {
    return { ...createInitialState(), money }
  }

  it('money が TUITION_GOAL - WAGE_PER_TRIP - 1 のとき isClear は false（1手前より手前）', () => {
    const state = stateWithMoney(TUITION_GOAL - WAGE_PER_TRIP - 1)
    const next = boardPassengers(state)
    expect(next.money).toBe(TUITION_GOAL - 1)
    expect(next.isClear).toBe(false)
    expect(next.isGameOver).toBe(false)
  })

  it('money が TUITION_GOAL - WAGE_PER_TRIP のとき boardPassengers で TUITION_GOAL に到達して isClear になる（境界: ちょうど）', () => {
    const state = stateWithMoney(TUITION_GOAL - WAGE_PER_TRIP)
    const next = boardPassengers(state)
    expect(next.money).toBe(TUITION_GOAL)
    expect(next.isClear).toBe(true)
    expect(next.isGameOver).toBe(true)
  })

  it('money が TUITION_GOAL - WAGE_PER_TRIP + 1 のとき boardPassengers で TUITION_GOAL を超えて isClear になる（境界: 超過）', () => {
    const state = stateWithMoney(TUITION_GOAL - WAGE_PER_TRIP + 1)
    const next = boardPassengers(state)
    expect(next.money).toBe(TUITION_GOAL + 1)
    expect(next.isClear).toBe(true)
    expect(next.isGameOver).toBe(true)
  })
})

// ─── finalizeInput / elder ミスペナルティ ────────────────────

describe('finalizeInput / elder ミスペナルティ', () => {
  it('elder が pressedBy===null のとき mistakes += 2', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_ELDER, targetFloor: 3, pressedBy: null },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(state.mistakes + 2)
  })

  it('normal が pressedBy===null のとき mistakes += 1', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_NORMAL, targetFloor: 3, pressedBy: null },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(state.mistakes + 1)
  })

  it('elder + normal 混在: elder×1 + normal×1 で合計 3 増える', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_ELDER, targetFloor: 3, pressedBy: null },
      { resident: RESIDENT_NORMAL, targetFloor: 4, pressedBy: null },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(state.mistakes + 3)
  })

  it('elder が pressedBy==="player" の場合はミスを加算しない', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_ELDER, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(state.mistakes)
  })
})

// ─── finalizeInput / MAX_MISTAKES ゲームオーバー ─────────────

describe('finalizeInput / MAX_MISTAKES ゲームオーバー', () => {
  it('elder ミスで mistakes が MAX_MISTAKES に達すると isGameOver になる', () => {
    // elder 1人で +2。mistakes = MAX_MISTAKES - 2 からスタートで境界
    const passengers: Passenger[] = [
      { resident: RESIDENT_ELDER, targetFloor: 3, pressedBy: null },
    ]
    const state = {
      ...stateWithPassengers(passengers),
      mistakes: MAX_MISTAKES - 2,
    }
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(MAX_MISTAKES)
    expect(next.isGameOver).toBe(true)
  })

  it('normal ミスで mistakes が MAX_MISTAKES に達すると isGameOver になる', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_NORMAL, targetFloor: 3, pressedBy: null },
    ]
    const state = {
      ...stateWithPassengers(passengers),
      mistakes: MAX_MISTAKES - 1,
    }
    const next = finalizeInput(state)
    expect(next.mistakes).toBe(MAX_MISTAKES)
    expect(next.isGameOver).toBe(true)
  })

  it('elder は mistakes +2 なので normal より早くゲームオーバーになる', () => {
    // mistakes = MAX_MISTAKES - 2 の場合、
    // normal は 1 加算でまだゲームオーバーにならないが elder は 2 加算でなる
    const normalPassengers: Passenger[] = [
      { resident: RESIDENT_NORMAL, targetFloor: 3, pressedBy: null },
    ]
    const elderPassengers: Passenger[] = [
      { resident: RESIDENT_ELDER, targetFloor: 3, pressedBy: null },
    ]
    const base = MAX_MISTAKES - 2

    const normalNext = finalizeInput({
      ...stateWithPassengers(normalPassengers),
      mistakes: base,
    })
    const elderNext = finalizeInput({
      ...stateWithPassengers(elderPassengers),
      mistakes: base,
    })

    expect(normalNext.isGameOver).toBe(false) // +1 → MAX-1、まだ
    expect(elderNext.isGameOver).toBe(true) // +2 → MAX、ゲームオーバー
  })
})

// ─── finalizeInput / 子供の悪戯 Passenger ─────────────────────

describe('finalizeInput / 子供の悪戯 Passenger', () => {
  it('child がいて rng < 0.5 の場合、空き階に pressedBy===child の Passenger が追加される', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.1))
    const childP = next.passengers.filter(p => p.pressedBy === 'child')
    expect(childP.length).toBeGreaterThan(0)
  })

  it('child がいても rng >= 0.5 の場合、悪戯 Passenger は追加されない', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.9))
    const childP = next.passengers.filter(p => p.pressedBy === 'child')
    expect(childP.length).toBe(0)
  })

  it('境界値: rng がちょうど 0.5 の場合は発動しない（< 0.5 が条件）', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.5))
    expect(next.passengers.filter(p => p.pressedBy === 'child')).toHaveLength(0)
  })

  it('境界値: rng が 0.5 の直前 (0.499...) の場合は発動する', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.499999))
    expect(
      next.passengers.filter(p => p.pressedBy === 'child').length
    ).toBeGreaterThan(0)
  })

  it('悪戯 Passenger の targetFloor は既存 passengers の targetFloor と重複しない', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.1))
    const childP = next.passengers.find(p => p.pressedBy === 'child')
    expect(childP).toBeDefined()
    expect(childP!.targetFloor).not.toBe(3)
  })

  it('悪戯の階選択: 2回目の rng が 0 なら空き階の先頭、1 に近い値なら末尾が選ばれる', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_CHILD, targetFloor: 3, pressedBy: 'player' },
    ]
    const state = stateWithPassengers(passengers)
    // 空き階は 2,4,5,...,floorCount。先頭は 2
    const first = finalizeInput(state, seqRng([0.1, 0]))
    expect(
      first.passengers.find(p => p.pressedBy === 'child')!.targetFloor
    ).toBe(2)
    const last = finalizeInput(state, seqRng([0.1, 0.999999]))
    expect(
      last.passengers.find(p => p.pressedBy === 'child')!.targetFloor
    ).toBe(state.floorCount)
  })

  it('child がいない場合、悪戯 Passenger は追加されない', () => {
    const passengers: Passenger[] = [
      { resident: RESIDENT_NORMAL, targetFloor: 3, pressedBy: null },
    ]
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.1))
    const childP = next.passengers.filter(p => p.pressedBy === 'child')
    expect(childP.length).toBe(0)
  })

  it('全階が埋まっている場合、悪戯 Passenger は追加されない', () => {
    const passengers: Passenger[] = []
    passengers.push({
      resident: RESIDENT_CHILD,
      targetFloor: 2,
      pressedBy: 'player',
    })
    for (let f = 3; f <= FLOOR_COUNT; f++) {
      passengers.push({
        resident: RESIDENT_NORMAL,
        targetFloor: f,
        pressedBy: 'player',
      })
    }
    const state = stateWithPassengers(passengers)
    const next = finalizeInput(state, constRng(0.1))
    const childP = next.passengers.filter(p => p.pressedBy === 'child')
    expect(childP.length).toBe(0)
  })
})

// ─── playerPressFloor / child キャンセル ─────────────────────

describe('playerPressFloor / child キャンセル', () => {
  it('child ボタンの階を再タップすると悪戯 Passenger が除去される', () => {
    const childPassenger: Passenger = {
      resident: RESIDENT_CHILD,
      targetFloor: 5,
      pressedBy: 'child',
    }
    const state = stateWithPassengers([childPassenger])
    const next = playerPressFloor(state, 5)
    expect(next.passengers.find(p => p.pressedBy === 'child')).toBeUndefined()
    expect(next.passengers.length).toBe(state.passengers.length - 1)
  })

  it('child ボタンがない状態で playerPressFloor を呼ぶと通常動作（pressedBy === null を player に）', () => {
    const normalPassenger: Passenger = {
      resident: RESIDENT_NORMAL,
      targetFloor: 4,
      pressedBy: null,
    }
    const state = stateWithPassengers([normalPassenger])
    const next = playerPressFloor(state, 4)
    const pressed = next.passengers.find(p => p.targetFloor === 4)
    expect(pressed?.pressedBy).toBe('player')
  })

  it('child キャンセル後、同じ階に null の Passenger がいても除去のみで player 扱いにはならない', () => {
    // child ボタンが先にヒットして除去 → null の Passenger には触れない
    const childPassenger: Passenger = {
      resident: RESIDENT_CHILD,
      targetFloor: 5,
      pressedBy: 'child',
    }
    const normalPassenger: Passenger = {
      resident: RESIDENT_NORMAL,
      targetFloor: 5,
      pressedBy: null,
    }
    const state = stateWithPassengers([childPassenger, normalPassenger])
    const next = playerPressFloor(state, 5)
    // child は除去される
    expect(next.passengers.find(p => p.pressedBy === 'child')).toBeUndefined()
    // null の Passenger は player に変わらず null のまま残る
    const remaining = next.passengers.find(p => p.targetFloor === 5)
    expect(remaining?.pressedBy).toBe(null)
  })
})

// ─── boardPassengers / ゲームオーバーとクリアの排他性 ─────────

describe('boardPassengers / ゲームオーバーとクリアの排他性', () => {
  it('isGameOver=true の状態で TUITION_GOAL に到達しても isClear は false のまま', () => {
    const state = {
      ...createInitialState(),
      money: TUITION_GOAL - WAGE_PER_TRIP,
      isGameOver: true,
    }
    const next = boardPassengers(state)
    expect(next.money).toBe(TUITION_GOAL)
    expect(next.isClear).toBe(false)
    expect(next.isGameOver).toBe(true)
  })
})

// ─── floorCount 動的階数 ─────────────────────────────────────

describe('createInitialState / floorCount', () => {
  it('初期 floorCount は FLOOR_COUNT (=8) である', () => {
    const state = createInitialState()
    expect(state.floorCount).toBe(FLOOR_COUNT)
    expect(state.floorCount).toBe(8)
  })
})

describe('boardPassengers / floorCount 増加', () => {
  /** totalTrips を指定値にして boardPassengers を1回呼ぶヘルパー */
  function stateAtTrips(totalTrips: number, floorCount: number): GameState {
    return { ...createInitialState(), totalTrips, floorCount }
  }

  it('totalTrips 19→20 で floorCount が 1 増える', () => {
    const state = stateAtTrips(19, FLOOR_COUNT)
    const next = boardPassengers(state)
    expect(next.totalTrips).toBe(20)
    expect(next.floorCount).toBe(FLOOR_COUNT + 1)
  })

  it('totalTrips 39→40 で floorCount がさらに 1 増える', () => {
    const state = stateAtTrips(39, FLOOR_COUNT + 1)
    const next = boardPassengers(state)
    expect(next.totalTrips).toBe(40)
    expect(next.floorCount).toBe(FLOOR_COUNT + 2)
  })

  it('20の倍数でないトリップでは floorCount は変わらない', () => {
    const state = stateAtTrips(10, FLOOR_COUNT)
    const next = boardPassengers(state)
    expect(next.floorCount).toBe(FLOOR_COUNT)
  })

  it('floorCount が FLOOR_COUNT_MAX のとき、それ以上増えない', () => {
    const state = stateAtTrips(19, FLOOR_COUNT_MAX)
    const next = boardPassengers(state)
    expect(next.totalTrips).toBe(20)
    expect(next.floorCount).toBe(FLOOR_COUNT_MAX)
  })

  it('初回 trip 0→1 では floorCount は増えない（totalTrips % 20 !== 0）', () => {
    const state = createInitialState() // totalTrips=0, floorCount=FLOOR_COUNT
    const next = boardPassengers(state)
    expect(next.totalTrips).toBe(1)
    expect(next.floorCount).toBe(FLOOR_COUNT)
  })
})

describe('buildWaitingQueue / floorCount フィルタ（boardPassengers 経由）', () => {
  it('floorCount=8 のとき 9F 以上の住民は waitingQueue に入らない', () => {
    // updateElevator(moving_down 到着) → buildWaitingQueue 再呼び出し
    // ここでは waitingQueue を空にして moving_down 到着をシミュレート
    const base = createInitialState()
    const state: GameState = {
      ...base,
      floorCount: 8,
      waitingQueue: [],
      elevator: {
        ...base.elevator,
        phase: 'moving_down',
        currentFloor: 1.01, // step > diff で到着判定される値
        doorTimerMs: 0,
        nextStopFloor: null,
      },
    }
    // deltaMS を大きくして moving_down → boarding 遷移
    const next = updateElevator(state, 5000)
    expect(next.waitingQueue.every(r => r.floor <= 8)).toBe(true)
  })
})

describe('tryRandomEvent', () => {
  const residents = [
    { name: 'Chan Siu-Ming', nameZh: '陳小明', floor: 2 },
    { name: 'Wong Wai-Keung', nameZh: '黃偉強', floor: 5 },
  ]

  it('rng > 0.15 のとき null を返す', () => {
    expect(tryRandomEvent(residents, constRng(0.9))).toBeNull()
  })

  it('境界値: rng がちょうど 0.15 のときイベントが発生する（> 0.15 が不発条件）', () => {
    expect(tryRandomEvent(residents, seqRng([0.15, 0, 0, 0]))).not.toBeNull()
  })

  it('境界値: rng が 0.15 の直後 (0.150...1) のとき null を返す', () => {
    expect(tryRandomEvent(residents, constRng(0.150001))).toBeNull()
  })

  it('rng <= 0.15 のとき RandomEvent を返す', () => {
    const ev = tryRandomEvent(residents, constRng(0.1))
    expect(ev).not.toBeNull()
    expect(ev!.residentName).toBeDefined()
    expect(ev!.text).toBeDefined()
  })

  it('gift_food イベントの moneyBonus は 30', () => {
    const ev = tryRandomEvent(residents, constRng(0))
    expect(ev!.kind).toBe('gift_food')
    expect(ev!.moneyBonus).toBe(30)
    expect(ev!.residentName).toBe('陳小明')
    expect(ev!.text).toBe('これ、食べな')
  })

  it('complaint イベントの moneyBonus は 0', () => {
    const ev = tryRandomEvent(residents, seqRng([0.1, 0.9, 0, 0]))
    expect(ev!.kind).toBe('complaint')
    expect(ev!.moneyBonus).toBe(0)
  })

  it.each([
    [0, 'gift_food'],
    [0.249999, 'gift_food'],
    [0.25, 'gift_book'],
    [0.5, 'cheer'],
    [0.75, 'complaint'],
    [0.999999, 'complaint'],
  ])('kind 選択の境界: 2回目の rng=%s で kind=%s', (kindRng, expected) => {
    const ev = tryRandomEvent(residents, seqRng([0.1, kindRng, 0, 0]))
    expect(ev!.kind).toBe(expected)
  })

  it('住民選択の境界: rng=0 で先頭、1に近い値で末尾が選ばれる', () => {
    expect(
      tryRandomEvent(residents, seqRng([0.1, 0, 0, 0]))!.residentName
    ).toBe('陳小明')
    expect(
      tryRandomEvent(residents, seqRng([0.1, 0, 0.999999, 0]))!.residentName
    ).toBe('黃偉強')
  })

  it('同じ seeded rng を使うと結果が決定論的に一致する', () => {
    const a = tryRandomEvent(residents, seededRng(42))
    const b = tryRandomEvent(residents, seededRng(42))
    expect(a).toEqual(b)
  })
})

describe('afterDoorClose / pendingEvent', () => {
  function doorOpenState(money = 0): GameState {
    const base = createInitialState(seededRng(1))
    return {
      ...base,
      money,
      elevator: {
        ...base.elevator,
        phase: 'door_open',
        currentFloor: 3,
        doorTimerMs: 10,
      },
    }
  }

  it('door_open 終了時に rng でイベントが発生すれば pendingEvent がセットされる', () => {
    const next = updateElevator(doorOpenState(), 5000, constRng(0.1))
    expect(next.pendingEvent).not.toBeNull()
  })

  it('door_open 終了時に rng > 0.15 なら pendingEvent は null のまま', () => {
    const next = updateElevator(doorOpenState(), 5000, constRng(0.9))
    expect(next.pendingEvent).toBeNull()
  })

  it('gift_food 発生時に money が +30 される', () => {
    const next = updateElevator(doorOpenState(100), 5000, constRng(0))
    expect(next.pendingEvent!.kind).toBe('gift_food')
    expect(next.money).toBe(130)
  })
})

// ─── RNG 注入 / 決定論 ───────────────────────────────────────

describe('createInitialState / RNG 注入', () => {
  it('同じ seeded rng では residents と waitingQueue の順序が一致する', () => {
    const a = createInitialState(seededRng(123))
    const b = createInitialState(seededRng(123))
    expect(a.residents.map(r => r.name)).toEqual(b.residents.map(r => r.name))
    expect(a.waitingQueue.map(r => r.name)).toEqual(
      b.waitingQueue.map(r => r.name)
    )
  })

  it('waitingQueue は floorCount 以下の住民のみで、residents の部分集合である', () => {
    const state = createInitialState(seededRng(7))
    expect(state.waitingQueue.every(r => r.floor <= state.floorCount)).toBe(
      true
    )
    const names = new Set(state.residents.map(r => r.name))
    expect(state.waitingQueue.every(r => names.has(r.name))).toBe(true)
  })
})

describe('buildWaitingQueue / RNG 注入', () => {
  const residents: Resident[] = [
    { name: 'A', nameZh: '甲', floor: 2 },
    { name: 'B', nameZh: '乙', floor: 5 },
    { name: 'C', nameZh: '丙', floor: 9 },
  ]

  it('floorCount を超える住民を除外する', () => {
    expect(
      buildWaitingQueue(residents, 8, seededRng(1)).map(r => r.name)
    ).toEqual(expect.arrayContaining(['A', 'B']))
    expect(
      buildWaitingQueue(residents, 8, seededRng(1)).some(r => r.name === 'C')
    ).toBe(false)
  })

  it('同じ seeded rng では順序が一致し、元の配列は変更しない', () => {
    const before = [...residents]
    const a = buildWaitingQueue(residents, 12, seededRng(99))
    const b = buildWaitingQueue(residents, 12, seededRng(99))
    expect(a.map(r => r.name)).toEqual(b.map(r => r.name))
    expect(residents).toEqual(before)
  })
})

// ─── 乗降オーバーレイ・ログ純粋関数 ──────────────────────────

describe('logKindForPressedBy', () => {
  it.each([
    ['player', 'correct'],
    ['self', 'miss'],
    ['child', 'miss'],
    ['auto', 'normal'],
    [null, 'normal'],
  ] as const)('pressedBy=%s → kind=%s', (pressedBy, expected) => {
    expect(logKindForPressedBy(pressedBy)).toBe(expected)
  })
})

describe('buildBoardingOverlayLines', () => {
  const r = (name: string, nameZh: string, floor: number): Resident => ({
    name,
    nameZh,
    floor,
  })

  it('1F: 待機列の上位3人を ↑nameZh で出す（階数は出さない）', () => {
    const queue = [r('A', '甲', 2), r('B', '乙', 3)]
    expect(
      buildBoardingOverlayLines({
        currentFloor: 1,
        waitingQueue: queue,
        passengers: [],
        residents: [],
      })
    ).toEqual([{ text: '↑ 甲' }, { text: '↑ 乙' }])
  })

  it('1F: ちょうど3人では「...他N人」行は付かない', () => {
    const queue = [r('A', '甲', 2), r('B', '乙', 3), r('C', '丙', 4)]
    const lines = buildBoardingOverlayLines({
      currentFloor: 1,
      waitingQueue: queue,
      passengers: [],
      residents: [],
    })
    expect(lines).toHaveLength(3)
    expect(lines.every(l => !l.text.startsWith('...'))).toBe(true)
  })

  it('1F: 4人では末尾に「...他1人」が付く', () => {
    const queue = [
      r('A', '甲', 2),
      r('B', '乙', 3),
      r('C', '丙', 4),
      r('D', '丁', 5),
    ]
    const lines = buildBoardingOverlayLines({
      currentFloor: 1,
      waitingQueue: queue,
      passengers: [],
      residents: [],
    })
    expect(lines).toHaveLength(4)
    expect(lines[3].text).toBe('...他1人')
  })

  it('1F: 待機列が空なら空配列', () => {
    expect(
      buildBoardingOverlayLines({
        currentFloor: 1,
        waitingQueue: [],
        passengers: [],
        residents: [],
      })
    ).toEqual([])
  })

  it('上階: 降車行が先、乗車行が後', () => {
    const alighting: Passenger = {
      resident: r('Alighting', '降甲', 3),
      targetFloor: 3,
      pressedBy: 'player',
    }
    const lines = buildBoardingOverlayLines({
      currentFloor: 3,
      waitingQueue: [],
      passengers: [alighting],
      residents: [alighting.resident, r('Boarding', '乗乙', 3)],
    })
    expect(lines).toEqual([{ text: '↓ 降甲' }, { text: '↑ 乗乙 (3F)' }])
  })

  it('上階: すでに乗っている住民は乗車行に出ない', () => {
    const resident = r('A', '甲', 3)
    const passenger: Passenger = {
      resident,
      targetFloor: 1,
      pressedBy: 'auto',
    }
    expect(
      buildBoardingOverlayLines({
        currentFloor: 3,
        waitingQueue: [],
        passengers: [passenger],
        residents: [resident],
      }).filter(l => l.text.startsWith('↑'))
    ).toHaveLength(0)
  })

  it('上階: 降車も乗車もなければ空配列', () => {
    expect(
      buildBoardingOverlayLines({
        currentFloor: 3,
        waitingQueue: [],
        passengers: [],
        residents: [],
      })
    ).toEqual([])
  })
})

describe('buildDoorCloseLogLines', () => {
  const passenger = (
    name: string,
    nameZh: string,
    pressedBy: Passenger['pressedBy']
  ): Passenger => ({
    resident: { name, nameZh, floor: 3 },
    targetFloor: 3,
    pressedBy,
  })

  it('player で降りた客は correct、自押し・child は miss、auto は normal', () => {
    const prev = [
      passenger('A', '甲', 'player'),
      passenger('B', '乙', 'self'),
      passenger('C', '丙', 'child'),
      passenger('D', '丁', 'auto'),
    ]
    const lines = buildDoorCloseLogLines({
      prevPassengers: prev,
      passengers: [],
      currentFloor: 3,
    })
    expect(lines).toEqual([
      { text: '3F: 甲 ↓', kind: 'correct' },
      { text: '3F: 乙 ↓', kind: 'miss' },
      { text: '3F: 丙 ↓', kind: 'miss' },
      { text: '3F: 丁 ↓', kind: 'normal' },
    ])
  })

  it('乗ってきた auto 客は「↑1F」normal ログになる', () => {
    const lines = buildDoorCloseLogLines({
      prevPassengers: [],
      passengers: [passenger('A', '甲', 'auto')],
      currentFloor: 3,
    })
    expect(lines).toEqual([{ text: '3F: 甲 ↑1F', kind: 'normal' }])
  })

  it('乗ってきた客でも auto でなければログにならない', () => {
    const lines = buildDoorCloseLogLines({
      prevPassengers: [],
      passengers: [passenger('A', '甲', 'player')],
      currentFloor: 3,
    })
    expect(lines).toEqual([])
  })

  it('乗り続けている客は降車・乗車どちらのログにもならない', () => {
    const p = passenger('A', '甲', 'player')
    expect(
      buildDoorCloseLogLines({
        prevPassengers: [p],
        passengers: [p],
        currentFloor: 3,
      })
    ).toEqual([])
  })
})
