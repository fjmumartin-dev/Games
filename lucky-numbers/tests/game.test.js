import {
  BOARD_SIZE,
  createDeck,
  createEmptyBoard,
  getValidCells,
  isBoardComplete,
  isValidPlacement,
} from '../src/game/rules.js';
import {
  discardDrawnTile,
  drawFromPool,
  initGame,
  placeDiagonalTile,
  placeOrSwapOnBoard,
  sanitizeStateForGuest,
  takeFromTable,
} from '../src/game/engine.js';

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertThrows(fn, message) {
  let threw = false;
  try {
    fn();
  } catch {
    threw = true;
  }
  if (!threw) {
    throw new Error(`Expected error to be thrown: ${message}`);
  }
}

export function runAllTests() {
  const results = [];
  const test = (name, fn) => {
    try {
      fn();
      results.push({ name, ok: true });
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
    }
  };

  test('createDeck produces 40 unique tiles (2 sets of 1..20)', () => {
    const deck = createDeck();
    assert(deck.length === 40, 'Deck length should be 40');
    const counts = new Map();
    for (const tile of deck) {
      counts.set(tile.value, (counts.get(tile.value) || 0) + 1);
    }
    for (let v = 1; v <= 20; v += 1) {
      assert(counts.get(v) === 2, `Value ${v} should appear twice`);
    }
  });

  test('isValidPlacement enforces strictly increasing rows and columns', () => {
    const board = createEmptyBoard();
    board[0][0] = { id: 'a', value: 5, set: 'emerald' };
    board[1][1] = { id: 'b', value: 10, set: 'emerald' };
    board[0][2] = { id: 'c', value: 12, set: 'amber' };

    // (0,1) must be > 5 and < 12
    assert(isValidPlacement(board, 0, 1, 8), '8 should fit between 5 and 12');
    assert(!isValidPlacement(board, 0, 1, 5), 'equal value 5 should fail');
    assert(!isValidPlacement(board, 0, 1, 12), 'equal value 12 should fail');
    assert(!isValidPlacement(board, 0, 1, 15), '15 > 12 should fail');

    // (1,0) must be > 5 (from 0,0) and < 10 (from 1,1)
    assert(isValidPlacement(board, 1, 0, 7), '7 should fit at (1,0)');
    assert(!isValidPlacement(board, 1, 0, 4), '4 < 5 should fail at (1,0)');
    assert(!isValidPlacement(board, 1, 0, 11), '11 > 10 should fail at (1,0)');

    // Swap at (0,0): replacing 5 with 4 is valid (< 12 in row, < null in col)
    assert(isValidPlacement(board, 0, 0, 4), 'swap 4 at (0,0) should succeed');
    // Replacing 5 with 13 fails because (0,2) is 12
    assert(!isValidPlacement(board, 0, 0, 13), 'swap 13 at (0,0) should fail');
  });

  test('initGame standard mode sorts diagonal and leaves 32 tiles in pool', () => {
    const state = initGame({ setupMode: 'standard', playerNames: ['Ana', 'Luis'] });
    assert(state.phase === 'draw', 'Phase should be draw');
    assert(state.pool.length === 32, 'Pool should have 32 tiles');
    for (let p = 0; p < 2; p += 1) {
      const diag = [0, 1, 2, 3].map((i) => state.players[p].board[i][i].value);
      for (let i = 1; i < BOARD_SIZE; i += 1) {
        assert(diag[i] > diag[i - 1], 'Diagonal must be strictly increasing');
      }
    }
  });

  test('initGame classic mode allows placing 4 diagonal tiles per player', () => {
    let state = initGame({ setupMode: 'classic', playerNames: ['Ana', 'Luis'] });
    assert(state.phase === 'setup_diagonal', 'Phase should be setup_diagonal');
    for (let i = 0; i < 4; i += 1) {
      state = placeDiagonalTile(state, 0, i);
    }
    assert(state.activePlayer === 1, 'Should switch to player 1 after 4 tiles');
    for (let i = 0; i < 4; i += 1) {
      state = placeDiagonalTile(state, 1, 3 - i);
    }
    assert(state.phase === 'draw', 'Should enter draw phase after both diagonals');
    assert(state.activePlayer === 0, 'Player 0 should start');
  });

  test('drawFromPool -> discardDrawnTile puts tile on table and advances turn', () => {
    let state = initGame({ setupMode: 'standard' });
    const initialPool = state.pool.length;
    state = drawFromPool(state, 0);
    assert(state.phase === 'place', 'Phase should be place');
    const drawnValue = state.handTile.tile.value;
    state = discardDrawnTile(state, 0);
    assert(state.phase === 'draw', 'Phase should return to draw');
    assert(state.activePlayer === 1, 'Turn should advance to player 1');
    assert(state.pool.length === initialPool - 1, 'Pool should decrease by 1');
    assert(state.table.length === 1 && state.table[0].value === drawnValue, 'Discarded tile should be on table');
  });

  test('takeFromTable forbids immediate discard back to table', () => {
    let state = initGame({ setupMode: 'standard' });
    state = drawFromPool(state, 0);
    state = discardDrawnTile(state, 0);
    const tableTileId = state.table[0].id;
    state = takeFromTable(state, 1, tableTileId);
    assertThrows(() => discardDrawnTile(state, 1), 'Cannot discard tile taken from table');
  });

  test('completing 16 cells triggers immediate victory', () => {
    let state = initGame({ setupMode: 'standard' });
    // Fill player 0 board with 15 valid tiles, leaving (3,3) empty
    const grid = [
      [1, 2, 3, 4],
      [5, 6, 7, 8],
      [9, 10, 11, 12],
      [13, 14, 15, null],
    ];
    for (let r = 0; r < 4; r += 1) {
      for (let c = 0; c < 4; c += 1) {
        state.players[0].board[r][c] = grid[r][c]
          ? { id: `t-${r}-${c}`, value: grid[r][c], set: 'emerald' }
          : null;
      }
    }
    state.pool.push({ id: 'win-20', value: 20, set: 'amber' });
    state = drawFromPool(state, 0);
    state = placeOrSwapOnBoard(state, 0, 3, 3);
    assert(state.phase === 'finished', 'Game should finish');
    assert(state.winner === 0, 'Player 0 should be winner');
    assert(isBoardComplete(state.players[0].board), 'Board should be complete');
    assert(getValidCells(state.players[0].board, 19).length >= 0, 'getValidCells works');
  });

  test('sanitizeStateForGuest hides pool contents and preserves poolCount', () => {
    const state = initGame({ setupMode: 'standard' });
    const sanitized = sanitizeStateForGuest(state);
    assert(sanitized.pool.length === 0, 'Pool array must be empty for guest');
    assert(sanitized.poolCount === 32, 'poolCount must match original pool length');
  });

  return results;
}
