/**
 * テスト専用の最小限の Node 組み込みモジュール宣言。
 *
 * 本体コードはブラウザ向けで @types/node を導入していないため、
 * テストからファイル実在・寸法を検証するのに必要な分だけを宣言する。
 */
declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array
}

declare module 'node:url' {
  export function fileURLToPath(url: URL | string): string
}
