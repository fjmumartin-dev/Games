/**
 * Pure game rules for Lucky Numbers (2 players, 4x4 grid, 40 tiles).
 */

export const BOARD_SIZE = 4;
export const MAX_VALUE = 20;
export const TILE_SETS = ['emerald', 'amber'];

/**
 * Creates a shuffled 40-tile deck (two sets of 1..20) using Fisher-Yates.
 * @param {() => number} [rng=Math.random]
 * @returns {Array<{id: string, value: number, set: string}>}
 */
export function createDeck(rng = Math.random) {
  const deck = [];
  for (const set of TILE_SETS) {
    for (let value = 1; value <= MAX_VALUE; value += 1) {
      deck.push({
        id: `${set}-${value}`,
        value,
        set,
      });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

/**
 * Creates an empty 4x4 board.
 * @returns {Array<Array<object|null>>}
 */
export function createEmptyBoard() {
  return Array.from({ length: BOARD_SIZE }, () =>
    Array.from({ length: BOARD_SIZE }, () => null)
  );
}

/**
 * Checks whether placing `value` at `(row, col)` preserves strictly increasing
 * rows (left-to-right) and columns (top-to-bottom).
 * Works for both empty cells and swaps on occupied cells.
 *
 * @param {Array<Array<object|null>>} board
 * @param {number} row
 * @param {number} col
 * @param {number} value
 * @returns {boolean}
 */
export function isValidPlacement(board, row, col, value) {
  if (row < 0 || row >= BOARD_SIZE || col < 0 || col >= BOARD_SIZE) {
    return false;
  }

  for (let c = 0; c < BOARD_SIZE; c += 1) {
    if (c === col) continue;
    const cell = board[row][c];
    if (!cell) continue;
    if (c < col && cell.value >= value) return false;
    if (c > col && cell.value <= value) return false;
  }

  for (let r = 0; r < BOARD_SIZE; r += 1) {
    if (r === row) continue;
    const cell = board[r][col];
    if (!cell) continue;
    if (r < row && cell.value >= value) return false;
    if (r > row && cell.value <= value) return false;
  }

  return true;
}

/**
 * Returns all valid `(row, col)` coordinates where `value` can be placed or swapped.
 * @param {Array<Array<object|null>>} board
 * @param {number} value
 * @returns {Array<{row: number, col: number, isSwap: boolean}>}
 */
export function getValidCells(board, value) {
  const valid = [];
  for (let row = 0; row < BOARD_SIZE; row += 1) {
    for (let col = 0; col < BOARD_SIZE; col += 1) {
      if (isValidPlacement(board, row, col, value)) {
        valid.push({ row, col, isSwap: board[row][col] !== null });
      }
    }
  }
  return valid;
}

/**
 * Counts how many tiles are currently placed on a board.
 * @param {Array<Array<object|null>>} board
 * @returns {number}
 */
export function countBoardTiles(board) {
  let count = 0;
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (board[r][c] !== null) count += 1;
    }
  }
  return count;
}

/**
 * Checks whether all 16 cells of the board are filled.
 * @param {Array<Array<object|null>>} board
 * @returns {boolean}
 */
export function isBoardComplete(board) {
  return countBoardTiles(board) === BOARD_SIZE * BOARD_SIZE;
}
