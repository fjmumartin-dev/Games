import {
  BOARD_SIZE,
  countBoardTiles,
  getValidCells,
} from './game/rules.js';
import {
  discardDrawnTile,
  drawFromPool,
  initGame,
  placeDiagonalTile,
  placeOrSwapOnBoard,
  sanitizeStateForGuest,
  takeFromTable,
} from './game/engine.js';
import { PeerGameClient } from './network/peer.js';

const appEl = document.getElementById('app');

const ui = {
  screen: 'lobby', // 'lobby' | 'game'
  mode: 'online', // 'online' | 'local'
  setupMode: 'standard', // 'standard' | 'classic'
  playerName: 'Jugador 1',
  player2Name: 'Jugador 2',
  joinCode: '',
  onlineSubmode: 'menu', // 'menu' | 'hosting' | 'joining'
  peerStatus: 'idle',
  peerMessage: '',
  roomCode: '',
  error: '',
  localPlayerIndex: 0, // 0 for host/local-start, 1 for guest
  gameState: null,
  showOpponentModal: false,
  showRulesModal: false,
  copied: false,
};

let peerClient = null;

// Pre-fill ?join=XXXX from invite URL
const params = new URLSearchParams(window.location.search);
const urlJoin = params.get('join');
if (urlJoin) {
  ui.mode = 'online';
  ui.onlineSubmode = 'joining';
  ui.joinCode = urlJoin.replace(/\D/g, '').slice(0, 4);
}

function vibrate(ms = 12) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function getPoolCount(state) {
  return typeof state.poolCount === 'number' ? state.poolCount : state.pool.length;
}

function getCurrentViewerIndex() {
  if (!ui.gameState) return 0;
  if (ui.mode === 'online') return ui.localPlayerIndex;
  return ui.gameState.activePlayer;
}

function syncToGuestIfHost() {
  if (ui.mode === 'online' && ui.localPlayerIndex === 0 && peerClient) {
    peerClient.sendStateSync(sanitizeStateForGuest(ui.gameState));
  }
}

function applyActionAsHost(action) {
  const state = ui.gameState;
  if (!state) return;
  try {
    let next = state;
    switch (action.type) {
      case 'DRAW_POOL':
        next = drawFromPool(state, action.playerIndex);
        break;
      case 'TAKE_TABLE':
        next = takeFromTable(state, action.playerIndex, action.tileId);
        break;
      case 'PLACE_BOARD':
        next = placeOrSwapOnBoard(state, action.playerIndex, action.row, action.col);
        break;
      case 'DISCARD':
        next = discardDrawnTile(state, action.playerIndex);
        break;
      case 'PLACE_DIAGONAL':
        next = placeDiagonalTile(state, action.playerIndex, action.diagIndex);
        break;
      default:
        return;
    }
    ui.gameState = next;
    ui.error = '';
    syncToGuestIfHost();
    render();
  } catch (err) {
    ui.error = err.message;
    render();
  }
}

function dispatchGameAction(action) {
  vibrate(12);
  if (ui.mode === 'local' || ui.localPlayerIndex === 0) {
    applyActionAsHost(action);
  } else if (peerClient) {
    peerClient.sendAction(action);
  }
}

function startLocalGame() {
  ui.mode = 'local';
  ui.error = '';
  ui.gameState = initGame({
    setupMode: ui.setupMode,
    playerNames: [
      ui.playerName.trim() || 'Jugador 1',
      ui.player2Name.trim() || 'Jugador 2',
    ],
  });
  ui.screen = 'game';
  render();
}

function createPeerClient() {
  peerClient?.destroy();
  peerClient = new PeerGameClient({
    onStatusChange: (status, detail) => {
      ui.peerStatus = status;
      if (status === 'creating') {
        ui.roomCode = detail;
        ui.peerMessage = 'Creando sala...';
      } else if (status === 'waiting') {
        ui.roomCode = detail;
        ui.peerMessage = 'Esperando a que se una tu rival...';
      } else if (status === 'connecting') {
        ui.peerMessage = `Conectando a la sala ${detail}...`;
      } else if (status === 'connected') {
        ui.error = '';
        ui.peerMessage = '¡Conectado!';
      } else if (status === 'disconnected') {
        ui.error = detail;
      } else if (status === 'error') {
        ui.error = detail;
      }
      render();
    },
    onOpponentJoined: (guestName) => {
      ui.localPlayerIndex = 0;
      ui.gameState = initGame({
        setupMode: ui.setupMode,
        playerNames: [ui.playerName.trim() || 'Anfitrión', guestName],
      });
      ui.screen = 'game';
      syncToGuestIfHost();
      render();
    },
    onStateSync: (state) => {
      ui.localPlayerIndex = 1;
      ui.gameState = state;
      ui.screen = 'game';
      ui.error = '';
      render();
    },
    onRemoteAction: (action) => {
      if (ui.localPlayerIndex === 0) {
        applyActionAsHost(action);
      }
    },
    onRematchRequest: () => {
      if (ui.localPlayerIndex === 0 && ui.gameState) {
        ui.gameState = initGame({
          setupMode: ui.setupMode,
          playerNames: [
            ui.gameState.players[0].name,
            ui.gameState.players[1].name,
          ],
        });
        syncToGuestIfHost();
        render();
      }
    },
    onError: (msg) => {
      ui.error = msg;
      render();
    },
  });
}

function handleHostRoom() {
  ui.error = '';
  ui.mode = 'online';
  ui.onlineSubmode = 'hosting';
  ui.localPlayerIndex = 0;
  try {
    createPeerClient();
    peerClient.hostRoom(ui.playerName.trim() || 'Anfitrión');
  } catch (err) {
    ui.error = err.message;
  }
  render();
}

function handleJoinRoom() {
  ui.error = '';
  ui.mode = 'online';
  ui.localPlayerIndex = 1;
  try {
    createPeerClient();
    peerClient.joinRoom(ui.joinCode, ui.playerName.trim() || 'Invitado');
  } catch (err) {
    ui.error = err.message;
  }
  render();
}

function handleRematch() {
  vibrate(15);
  if (ui.mode === 'local') {
    ui.gameState = initGame({
      setupMode: ui.setupMode,
      playerNames: [
        ui.gameState.players[0].name,
        ui.gameState.players[1].name,
      ],
    });
    render();
    return;
  }
  if (ui.localPlayerIndex === 0) {
    ui.gameState = initGame({
      setupMode: ui.setupMode,
      playerNames: [
        ui.gameState.players[0].name,
        ui.gameState.players[1].name,
      ],
    });
    syncToGuestIfHost();
    render();
  } else {
    peerClient?.sendRematchRequest();
  }
}

function exitToLobby() {
  peerClient?.destroy();
  peerClient = null;
  ui.screen = 'lobby';
  ui.onlineSubmode = 'menu';
  ui.gameState = null;
  ui.showOpponentModal = false;
  ui.error = '';
  render();
}

function getInviteUrl() {
  const url = new URL(window.location.href);
  url.searchParams.set('join', ui.roomCode);
  return url.toString();
}

async function copyInviteLink() {
  const inviteUrl = getInviteUrl();
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Lucky Numbers — Invitación',
        text: `¡Únete a mi partida de Lucky Numbers! Código: ${ui.roomCode}`,
        url: inviteUrl,
      });
      return;
    } catch {
      // Fallback to clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(inviteUrl);
    ui.copied = true;
    render();
    setTimeout(() => {
      ui.copied = false;
      render();
    }, 2000);
  } catch {
    ui.error = `Comparte este código: ${ui.roomCode}`;
    render();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderTile(tile, extraClass = '') {
  return `
    <div class="tile ${tile.set} ${extraClass}">
      <span class="tile-value">${tile.value}</span>
      <span class="tile-clover">♣</span>
    </div>
  `;
}

function renderLobby() {
  return `
    <div class="lobby">
      <div class="brand-header">
        <img src="./clover.svg" alt="Lucky Numbers" class="brand-logo" />
        <h1 class="brand-title">Lucky Numbers</h1>
        <p class="brand-subtitle">Jardín de Tréboles · 2 Jugadores</p>
      </div>

      ${ui.error ? `<div class="error-banner">${escapeHtml(ui.error)}</div>` : ''}

      <div class="card">
        <label class="field-label" for="player-name">Tu nombre</label>
        <input id="player-name" class="input" maxlength="16" value="${escapeHtml(ui.playerName)}" placeholder="Ej. Marta" />

        <div style="margin-top: 10px;">
          <span class="field-label">Preparación inicial</span>
          <div class="segmented">
            <button class="seg-btn ${ui.setupMode === 'standard' ? 'active' : ''}" data-setup="standard">
              Estándar (auto)
            </button>
            <button class="seg-btn ${ui.setupMode === 'classic' ? 'active' : ''}" data-setup="classic">
              Clásica (diagonal)
            </button>
          </div>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title">🌐 Jugar Online (Código de Invitación)</h2>
        ${
          ui.onlineSubmode === 'hosting'
            ? `
              <div class="code-box">
                <div class="field-label">Código de sala</div>
                <div class="code-digits">${ui.roomCode || '....'}</div>
                <p class="status-text">${escapeHtml(ui.peerMessage)}</p>
              </div>
              <div class="row-gap">
                <button id="btn-share" class="btn btn-gold" ${!ui.roomCode ? 'disabled' : ''}>
                  ${ui.copied ? '¡Enlace copiado!' : 'Compartir invitación'}
                </button>
                <button id="btn-cancel-online" class="btn btn-secondary" style="width:auto;">Cancelar</button>
              </div>
            `
            : ui.onlineSubmode === 'joining'
              ? `
                <label class="field-label" for="join-code">Código de 4 dígitos</label>
                <div class="row-gap">
                  <input id="join-code" class="input" inputmode="numeric" maxlength="4" value="${escapeHtml(ui.joinCode)}" placeholder="Ej. 4829" style="text-align:center;font-weight:800;letter-spacing:0.2em;" />
                  <button id="btn-join-confirm" class="btn btn-primary">Entrar</button>
                </div>
                ${ui.peerMessage ? `<p class="status-text">${escapeHtml(ui.peerMessage)}</p>` : ''}
                <button id="btn-cancel-online" class="btn btn-secondary" style="margin-top:8px;">Volver</button>
              `
              : `
                <div class="row-gap">
                  <button id="btn-host" class="btn btn-primary">Crear sala</button>
                  <button id="btn-join-open" class="btn btn-gold">Tengo código</button>
                </div>
              `
        }
      </div>

      <div class="card">
        <h2 class="card-title">📱 Jugar en Local (Mismo Móvil)</h2>
        <label class="field-label" for="player2-name">Nombre Jugador 2</label>
        <div class="row-gap">
          <input id="player2-name" class="input" maxlength="16" value="${escapeHtml(ui.player2Name)}" placeholder="Jugador 2" />
          <button id="btn-local-start" class="btn btn-secondary" style="width:auto; white-space:nowrap;">Jugar</button>
        </div>
      </div>

      <button id="btn-rules" class="btn btn-secondary" style="padding:10px;">📖 ¿Cómo se juega?</button>
    </div>
    ${ui.showRulesModal ? renderRulesModal() : ''}
  `;
}

function renderRulesModal() {
  return `
    <div class="modal-backdrop" id="modal-rules-close">
      <div class="modal-card" onclick="event.stopPropagation()">
        <h3 class="modal-title">Cómo jugar a Lucky Numbers</h3>
        <div style="font-size:0.86rem; line-height:1.45; color:#e2e8f0; display:flex; flex-direction:column; gap:8px;">
          <p style="margin:0;">1. Completa tu jardín <strong>4×4</strong> antes que tu rival.</p>
          <p style="margin:0;">2. Cada <strong>fila</strong> debe crecer estrictamente de izquierda a derecha, y cada <strong>columna</strong> de arriba a abajo.</p>
          <p style="margin:0;">3. En tu turno: <strong>roba del mazo</strong> o <strong>toma una ficha de la mesa</strong>. Luego colócala en un hueco válido, intercámbiala por una ya colocada (la antigua va a la mesa) o descártala (solo si robaste del mazo).</p>
        </div>
        <button id="btn-close-rules" class="btn btn-primary">¡Entendido!</button>
      </div>
    </div>
  `;
}

function renderGameScreen() {
  const state = ui.gameState;
  const viewerIdx = getCurrentViewerIndex();
  const opponentIdx = 1 - viewerIdx;
  const viewer = state.players[viewerIdx];
  const opponent = state.players[opponentIdx];
  const isMyTurn =
    state.phase !== 'finished' &&
    (ui.mode === 'local' || state.activePlayer === viewerIdx);
  const poolCount = getPoolCount(state);

  const validMap = new Map();
  if (isMyTurn && state.handTile) {
    if (state.phase === 'setup_diagonal') {
      for (let i = 0; i < BOARD_SIZE; i += 1) {
        if (!viewer.board[i][i]) {
          validMap.set(`${i}-${i}`, { isSwap: false });
        }
      }
    } else if (state.phase === 'place') {
      for (const cell of getValidCells(viewer.board, state.handTile.tile.value)) {
        validMap.set(`${cell.row}-${cell.col}`, { isSwap: cell.isSwap });
      }
    }
  }

  const turnLabel =
    state.phase === 'finished'
      ? `🏆 Ganó ${state.players[state.winner].name}`
      : state.phase === 'setup_diagonal'
        ? isMyTurn
          ? 'Tu turno: coloca en la diagonal'
          : `Diagonal de ${state.players[state.activePlayer].name}`
        : isMyTurn
          ? state.phase === 'draw'
            ? 'Tu turno: roba o toma ficha'
            : 'Tu turno: coloca o descarta'
          : `Turno de ${state.players[state.activePlayer].name}`;

  return `
    <div class="game-screen">
      <div class="top-bar">
        <button id="btn-exit" class="icon-btn">Salir</button>
        <div class="turn-pill ${isMyTurn ? 'my-turn' : ''}">${escapeHtml(turnLabel)}</div>
        <button id="btn-rules-game" class="icon-btn">?</button>
      </div>

      ${ui.error ? `<div class="error-banner">${escapeHtml(ui.error)}</div>` : ''}

      <div class="opponent-strip" id="btn-open-opponent" title="Toca para ampliar">
        <div class="opponent-meta">
          <div class="opponent-name">
            ${escapeHtml(opponent.name)} · ${countBoardTiles(opponent.board)}/16
          </div>
          <div class="opponent-hint">Toca para ver su tablero en grande</div>
        </div>
        <div class="mini-board">
          ${opponent.board
            .flat()
            .map(
              (cell) =>
                `<div class="mini-cell ${cell ? 'filled' : ''}">${cell ? cell.value : ''}</div>`
            )
            .join('')}
        </div>
      </div>

      <div class="table-zone">
        <div class="action-log">${escapeHtml(state.lastAction?.text || '')}</div>
        <div class="table-row">
          <button
            id="btn-draw-pool"
            class="pool-btn ${isMyTurn && state.phase === 'draw' && poolCount > 0 ? 'can-draw' : ''}"
            ${!(isMyTurn && state.phase === 'draw' && poolCount > 0) ? 'disabled' : ''}
          >
            <span class="pool-count">${poolCount}</span>
            <span class="pool-label">Mazo</span>
          </button>

          <div class="table-tiles-wrap">
            ${
              state.table.length === 0
                ? `<span class="table-empty">Mesa vacía</span>`
                : state.table
                    .map(
                      (tile) => `
                        <div data-table-tile="${tile.id}" style="cursor:${isMyTurn && state.phase === 'draw' ? 'pointer' : 'default'};">
                          ${renderTile(tile)}
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        </div>

        ${
          isMyTurn && state.handTile
            ? `
              <div class="hand-bar">
                <div class="hand-info">
                  ${renderTile(state.handTile.tile)}
                  <span>${
                    state.phase === 'setup_diagonal'
                      ? 'Toca una casilla ♣ de tu diagonal'
                      : 'Toca una casilla iluminada'
                  }</span>
                </div>
                ${
                  state.phase === 'place' && state.handTile.source === 'pool'
                    ? `<button id="btn-discard" class="btn btn-danger discard-btn">Descartar</button>`
                    : ''
                }
              </div>
            `
            : ''
        }
      </div>

      <div class="board-wrapper">
        <div class="board-header">
          <span>🌿 ${escapeHtml(viewer.name)}</span>
          <span>${countBoardTiles(viewer.board)} / 16 tréboles</span>
        </div>
        <div class="board-grid">
          ${viewer.board
            .map((row, r) =>
              row
                .map((cell, c) => {
                  const key = `${r}-${c}`;
                  const validInfo = validMap.get(key);
                  const classes = [
                    'board-cell',
                    r === c ? 'diagonal' : '',
                    validInfo
                      ? validInfo.isSwap
                        ? 'valid-swap'
                        : 'valid-target'
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' ');
                  return `
                    <button class="${classes}" data-row="${r}" data-col="${c}">
                      ${cell ? renderTile(cell) : ''}
                    </button>
                  `;
                })
                .join('')
            )
            .join('')}
        </div>
      </div>
    </div>

    ${ui.showOpponentModal ? renderOpponentModal(opponent) : ''}
    ${state.phase === 'finished' ? renderVictoryModal(state) : ''}
    ${ui.showRulesModal ? renderRulesModal() : ''}
  `;
}

function renderOpponentModal(opponent) {
  return `
    <div class="modal-backdrop" id="modal-opponent-close">
      <div class="modal-card" onclick="event.stopPropagation()">
        <h3 class="modal-title">Jardín de ${escapeHtml(opponent.name)}</h3>
        <div class="board-wrapper">
          <div class="board-grid">
            ${opponent.board
              .map((row, r) =>
                row
                  .map(
                    (cell, c) => `
                      <div class="board-cell ${r === c ? 'diagonal' : ''}">
                        ${cell ? renderTile(cell) : ''}
                      </div>
                    `
                  )
                  .join('')
              )
              .join('')}
          </div>
        </div>
        <button id="btn-close-opponent" class="btn btn-primary">Cerrar</button>
      </div>
    </div>
  `;
}

function renderVictoryModal(state) {
  const winnerName = state.players[state.winner]?.name || 'Ganador';
  return `
    <div class="modal-backdrop">
      <div class="modal-card">
        <h3 class="modal-title">🎉 ¡${escapeHtml(winnerName)} gana!</h3>
        <p class="status-text" style="font-size:0.9rem; color:#e2e8f0;">
          Completó su jardín de 16 tréboles en ${state.turnNumber} turnos.
        </p>
        <button id="btn-rematch" class="btn btn-primary">🔄 Revancha rápida</button>
        <button id="btn-victory-exit" class="btn btn-secondary">Volver al inicio</button>
      </div>
    </div>
  `;
}

function bindEvents() {
  if (ui.screen === 'lobby') {
    document.getElementById('player-name')?.addEventListener('input', (e) => {
      ui.playerName = e.target.value;
    });
    document.getElementById('player2-name')?.addEventListener('input', (e) => {
      ui.player2Name = e.target.value;
    });
    document.getElementById('join-code')?.addEventListener('input', (e) => {
      ui.joinCode = e.target.value.replace(/\D/g, '').slice(0, 4);
      e.target.value = ui.joinCode;
    });
    document.querySelectorAll('[data-setup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.setupMode = btn.dataset.setup;
        render();
      });
    });
    document.getElementById('btn-host')?.addEventListener('click', handleHostRoom);
    document.getElementById('btn-join-open')?.addEventListener('click', () => {
      ui.onlineSubmode = 'joining';
      ui.error = '';
      render();
    });
    document.getElementById('btn-join-confirm')?.addEventListener('click', handleJoinRoom);
    document.getElementById('btn-cancel-online')?.addEventListener('click', () => {
      peerClient?.destroy();
      ui.onlineSubmode = 'menu';
      ui.error = '';
      ui.peerMessage = '';
      render();
    });
    document.getElementById('btn-share')?.addEventListener('click', copyInviteLink);
    document.getElementById('btn-local-start')?.addEventListener('click', startLocalGame);
    document.getElementById('btn-rules')?.addEventListener('click', () => {
      ui.showRulesModal = true;
      render();
    });
  } else {
    const state = ui.gameState;
    const viewerIdx = getCurrentViewerIndex();
    document.getElementById('btn-exit')?.addEventListener('click', exitToLobby);
    document.getElementById('btn-rules-game')?.addEventListener('click', () => {
      ui.showRulesModal = true;
      render();
    });
    document.getElementById('btn-open-opponent')?.addEventListener('click', () => {
      ui.showOpponentModal = true;
      render();
    });
    document.getElementById('btn-close-opponent')?.addEventListener('click', () => {
      ui.showOpponentModal = false;
      render();
    });
    document.getElementById('modal-opponent-close')?.addEventListener('click', () => {
      ui.showOpponentModal = false;
      render();
    });
    document.getElementById('btn-draw-pool')?.addEventListener('click', () => {
      dispatchGameAction({ type: 'DRAW_POOL', playerIndex: viewerIdx });
    });
    document.getElementById('btn-discard')?.addEventListener('click', () => {
      dispatchGameAction({ type: 'DISCARD', playerIndex: viewerIdx });
    });
    document.querySelectorAll('[data-table-tile]').forEach((el) => {
      el.addEventListener('click', () => {
        if (state.phase !== 'draw') return;
        dispatchGameAction({
          type: 'TAKE_TABLE',
          playerIndex: viewerIdx,
          tileId: el.dataset.tableTile,
        });
      });
    });
    document.querySelectorAll('.board-grid .board-cell[data-row]').forEach((cell) => {
      cell.addEventListener('click', () => {
        const row = Number(cell.dataset.row);
        const col = Number(cell.dataset.col);
        if (state.phase === 'setup_diagonal') {
          if (row !== col) return;
          dispatchGameAction({
            type: 'PLACE_DIAGONAL',
            playerIndex: viewerIdx,
            diagIndex: row,
          });
        } else if (state.phase === 'place') {
          dispatchGameAction({
            type: 'PLACE_BOARD',
            playerIndex: viewerIdx,
            row,
            col,
          });
        }
      });
    });
    document.getElementById('btn-rematch')?.addEventListener('click', handleRematch);
    document.getElementById('btn-victory-exit')?.addEventListener('click', exitToLobby);
  }

  document.getElementById('btn-close-rules')?.addEventListener('click', () => {
    ui.showRulesModal = false;
    render();
  });
  document.getElementById('modal-rules-close')?.addEventListener('click', () => {
    ui.showRulesModal = false;
    render();
  });
}

function render() {
  appEl.innerHTML = ui.screen === 'lobby' ? renderLobby() : renderGameScreen();
  bindEvents();
}

render();
