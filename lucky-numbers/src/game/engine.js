/**
 * Deterministic state transitions for Lucky Numbers (2 players).
 */

import {
  BOARD_SIZE,
  createDeck,
  createEmptyBoard,
  isBoardComplete,
  isValidPlacement,
} from './rules.js';

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function cloneState(state) {
  return {
    ...state,
    players: state.players.map((p) => ({
      ...p,
      board: cloneBoard(p.board),
    })),
    pool: state.pool.map((t) => ({ ...t })),
    table: state.table.map((t) => ({ ...t })),
    handTile: state.handTile
      ? { ...state.handTile, tile: { ...state.handTile.tile } }
      : null,
    lastAction: state.lastAction ? { ...state.lastAction } : null,
  };
}

/**
 * Initializes a new 2-player Lucky Numbers game.
 * @param {{ setupMode?: 'standard'|'classic', playerNames?: [string, string], rng?: () => number }} [options]
 */
export function initGame(options = {}) {
  const {
    setupMode = 'standard',
    playerNames = ['Jugador 1', 'Jugador 2'],
    rng = Math.random,
  } = options;

  const deck = createDeck(rng);
  const boards = [createEmptyBoard(), createEmptyBoard()];

  if (setupMode === 'standard') {
    const set0 = deck.filter((t) => t.set === 'emerald');
    const set1 = deck.filter((t) => t.set === 'amber');
    const p0Diag = set0.splice(0, BOARD_SIZE).sort((a, b) => a.value - b.value);
    const p1Diag = set1.splice(0, BOARD_SIZE).sort((a, b) => a.value - b.value);
    for (let i = 0; i < BOARD_SIZE; i += 1) {
      boards[0][i][i] = p0Diag[i];
      boards[1][i][i] = p1Diag[i];
    }
    // Re-shuffle remaining 32 tiles into the shared pool
    const pool = [...set0, ...set1];
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    return {
      setupMode,
      players: [
        { name: playerNames[0] || 'Jugador 1', board: boards[0] },
        { name: playerNames[1] || 'Jugador 2', board: boards[1] },
      ],
      pool,
      table: [],
      handTile: null,
      activePlayer: 0,
      phase: 'draw',
      setupPlacedCount: [BOARD_SIZE, BOARD_SIZE],
      winner: null,
      turnNumber: 1,
      lastAction: {
        playerIndex: 0,
        text: 'Partida iniciada. ¡Turno de ' + (playerNames[0] || 'Jugador 1') + '!',
      },
    };
  }

  // Classic variant: players draw 1 tile at a time and place it on their diagonal.
  const firstTile = deck.pop();
  return {
    setupMode: 'classic',
    players: [
      { name: playerNames[0] || 'Jugador 1', board: boards[0] },
      { name: playerNames[1] || 'Jugador 2', board: boards[1] },
    ],
    pool: deck,
    table: [],
    handTile: { tile: firstTile, source: 'setup' },
    activePlayer: 0,
    phase: 'setup_diagonal',
    setupPlacedCount: [0, 0],
    winner: null,
    turnNumber: 1,
    lastAction: {
      playerIndex: 0,
      text: 'Preparación clásica: coloca 4 fichas en tu diagonal.',
    },
  };
}

/**
 * Places the current setup tile on `(diagIndex, diagIndex)` during classic setup.
 */
export function placeDiagonalTile(state, playerIndex, diagIndex) {
  if (state.phase !== 'setup_diagonal') {
    throw new Error('No estás en la fase de preparación diagonal.');
  }
  if (state.activePlayer !== playerIndex) {
    throw new Error('No es tu turno.');
  }
  if (diagIndex < 0 || diagIndex >= BOARD_SIZE) {
    throw new Error('Posición diagonal inválida.');
  }
  if (!state.handTile) {
    throw new Error('No hay ficha para colocar.');
  }

  const next = cloneState(state);
  const board = next.players[playerIndex].board;
  if (board[diagIndex][diagIndex] !== null) {
    throw new Error('Esa casilla de la diagonal ya está ocupada.');
  }

  const tile = next.handTile.tile;
  board[diagIndex][diagIndex] = tile;
  next.setupPlacedCount[playerIndex] += 1;
  next.handTile = null;
  next.lastAction = {
    playerIndex,
    text: `${next.players[playerIndex].name} colocó el ${tile.value} en la diagonal.`,
  };

  if (next.setupPlacedCount[0] === BOARD_SIZE && next.setupPlacedCount[1] === BOARD_SIZE) {
    next.phase = 'draw';
    next.activePlayer = 0;
    next.lastAction = {
      playerIndex: 0,
      text: `¡Diagonales listas! Empieza ${next.players[0].name}.`,
    };
    return next;
  }

  // Switch to player 1 once player 0 finishes all 4 diagonal tiles
  if (next.setupPlacedCount[playerIndex] === BOARD_SIZE) {
    next.activePlayer = 1 - playerIndex;
  }
  next.handTile = { tile: next.pool.pop(), source: 'setup' };
  return next;
}

/**
 * Active player draws a face-down tile from the pool.
 */
export function drawFromPool(state, playerIndex) {
  if (state.phase !== 'draw') {
    throw new Error('No es momento de robar ficha.');
  }
  if (state.activePlayer !== playerIndex) {
    throw new Error('No es tu turno.');
  }
  if (state.pool.length === 0) {
    throw new Error('El mazo está vacío; toma una ficha de la mesa.');
  }

  const next = cloneState(state);
  const tile = next.pool.pop();
  next.handTile = { tile, source: 'pool' };
  next.phase = 'place';
  next.lastAction = {
    playerIndex,
    text: `${next.players[playerIndex].name} robó una ficha del mazo.`,
  };
  return next;
}

/**
 * Active player takes a face-up tile from the shared table.
 */
export function takeFromTable(state, playerIndex, tileId) {
  if (state.phase !== 'draw') {
    throw new Error('No es momento de tomar ficha.');
  }
  if (state.activePlayer !== playerIndex) {
    throw new Error('No es tu turno.');
  }

  const idx = state.table.findIndex((t) => t.id === tileId);
  if (idx === -1) {
    throw new Error('Esa ficha no está en la mesa.');
  }

  const next = cloneState(state);
  const [tile] = next.table.splice(idx, 1);
  next.handTile = { tile, source: 'table' };
  next.phase = 'place';
  next.lastAction = {
    playerIndex,
    text: `${next.players[playerIndex].name} tomó el ${tile.value} de la mesa.`,
  };
  return next;
}

/**
 * Active player places `handTile` on `(row, col)` (empty or swap).
 */
export function placeOrSwapOnBoard(state, playerIndex, row, col) {
  if (state.phase !== 'place') {
    throw new Error('Primero debes robar o tomar una ficha.');
  }
  if (state.activePlayer !== playerIndex) {
    throw new Error('No es tu turno.');
  }
  if (!state.handTile) {
    throw new Error('No tienes ninguna ficha en la mano.');
  }

  const board = state.players[playerIndex].board;
  const incoming = state.handTile.tile;
  if (!isValidPlacement(board, row, col, incoming.value)) {
    throw new Error('Posición inválida: filas y columnas deben crecer estrictamente.');
  }

  const next = cloneState(state);
  const targetBoard = next.players[playerIndex].board;
  const replaced = targetBoard[row][col];
  targetBoard[row][col] = incoming;
  next.handTile = null;

  if (replaced) {
    next.table.push(replaced);
    next.lastAction = {
      playerIndex,
      text: `${next.players[playerIndex].name} colocó el ${incoming.value} y devolvió el ${replaced.value} a la mesa.`,
    };
  } else {
    next.lastAction = {
      playerIndex,
      text: `${next.players[playerIndex].name} colocó el ${incoming.value} en su jardín.`,
    };
  }

  if (isBoardComplete(targetBoard)) {
    next.phase = 'finished';
    next.winner = playerIndex;
    next.lastAction = {
      playerIndex,
      text: `¡${next.players[playerIndex].name} completó su jardín y ganó la partida!`,
    };
    return next;
  }

  next.activePlayer = 1 - playerIndex;
  next.phase = 'draw';
  next.turnNumber += 1;
  return next;
}

/**
 * Active player discards a tile drawn from the pool onto the face-up table.
 * Not allowed if the tile was taken from the table.
 */
export function discardDrawnTile(state, playerIndex) {
  if (state.phase !== 'place') {
    throw new Error('No hay ficha en mano para descartar.');
  }
  if (state.activePlayer !== playerIndex) {
    throw new Error('No es tu turno.');
  }
  if (!state.handTile) {
    throw new Error('No tienes ninguna ficha en la mano.');
  }
  if (state.handTile.source !== 'pool') {
    throw new Error('No puedes devolver a la mesa una ficha que tomaste de la mesa.');
  }

  const next = cloneState(state);
  const discarded = next.handTile.tile;
  next.table.push(discarded);
  next.handTile = null;
  next.activePlayer = 1 - playerIndex;
  next.phase = 'draw';
  next.turnNumber += 1;
  next.lastAction = {
    playerIndex,
    text: `${next.players[playerIndex].name} descartó el ${discarded.value} a la mesa.`,
  };
  return next;
}

/**
 * Returns a view of the state safe to send to the Guest (hides face-down pool order).
 */
export function sanitizeStateForGuest(state) {
  return {
    ...state,
    poolCount: state.pool.length,
    pool: [],
  };
}
