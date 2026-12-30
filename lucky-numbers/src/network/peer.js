/**
 * PeerJS (WebRTC) P2P multiplayer client for Lucky Numbers.
 * Host holds authoritative game state; Guest sends intents/actions.
 */

const PEER_PREFIX = 'lucky-numbers-es-';

function generateRoomCode() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export class PeerGameClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = null;
    this.destroyed = false;
  }

  _emitStatus(status, detail = '') {
    this.handlers.onStatusChange?.(status, detail);
  }

  _ensurePeerGlobal() {
    if (typeof window.Peer === 'undefined') {
      throw new Error(
        'No se pudo cargar PeerJS. Comprueba tu conexión a internet para jugar online.'
      );
    }
  }

  /**
   * Creates a new room as Host and waits for a Guest connection.
   * @param {string} hostName
   */
  hostRoom(hostName) {
    this._ensurePeerGlobal();
    this.destroy();
    this.destroyed = false;
    this.role = 'host';
    this._tryCreateHostPeer(hostName, 0);
  }

  _tryCreateHostPeer(hostName, attempt) {
    if (this.destroyed) return;
    if (attempt > 5) {
      this._emitStatus('error', 'No se pudo generar un código de sala libre.');
      return;
    }

    const code = generateRoomCode();
    this.roomCode = code;
    this._emitStatus('creating', code);

    const peer = new window.Peer(`${PEER_PREFIX}${code}`, {
      debug: 1,
    });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      this._emitStatus('waiting', code);
    });

    peer.on('connection', (conn) => {
      if (this.destroyed) return;
      if (this.conn && this.conn.open) {
        conn.close();
        return;
      }
      this.conn = conn;
      this._bindConnection(conn, hostName);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      if (err.type === 'unavailable-id') {
        peer.destroy();
        this._tryCreateHostPeer(hostName, attempt + 1);
        return;
      }
      this._emitStatus('error', `Error de conexión: ${err.message || err.type}`);
    });
  }

  /**
   * Joins an existing room as Guest using a 4-digit code.
   * @param {string} rawCode
   * @param {string} guestName
   */
  joinRoom(rawCode, guestName) {
    this._ensurePeerGlobal();
    const code = rawCode.replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4) {
      this._emitStatus('error', 'Introduce un código válido de 4 dígitos.');
      return;
    }

    this.destroy();
    this.destroyed = false;
    this.role = 'guest';
    this.roomCode = code;
    this._emitStatus('connecting', code);

    const peer = new window.Peer({ debug: 1 });
    this.peer = peer;

    peer.on('open', () => {
      if (this.destroyed) return;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      this.conn = conn;
      this._bindConnection(conn, guestName);
    });

    peer.on('error', (err) => {
      if (this.destroyed) return;
      const msg =
        err.type === 'peer-unavailable'
          ? `No se encontró ninguna sala con el código ${code}.`
          : `Error de conexión: ${err.message || err.type}`;
      this._emitStatus('error', msg);
    });
  }

  _bindConnection(conn, localName) {
    conn.on('open', () => {
      if (this.destroyed) return;
      this._emitStatus('connected', this.roomCode);
      if (this.role === 'guest') {
        this.send({ type: 'JOIN_INFO', name: localName });
      }
    });

    conn.on('data', (data) => {
      if (this.destroyed || !data || typeof data !== 'object') return;
      switch (data.type) {
        case 'JOIN_INFO':
          this.handlers.onOpponentJoined?.(data.name || 'Jugador 2');
          break;
        case 'STATE_SYNC':
          this.handlers.onStateSync?.(data.state);
          break;
        case 'ACTION':
          this.handlers.onRemoteAction?.(data.action);
          break;
        case 'REMATCH_REQUEST':
          this.handlers.onRematchRequest?.();
          break;
        case 'ERROR':
          this.handlers.onError?.(data.message);
          break;
        default:
          break;
      }
    });

    conn.on('close', () => {
      if (this.destroyed) return;
      this._emitStatus('disconnected', 'El rival se ha desconectado.');
    });

    conn.on('error', (err) => {
      if (this.destroyed) return;
      this._emitStatus('error', `Error en la sala: ${err.message || err.type}`);
    });
  }

  send(payload) {
    if (this.conn && this.conn.open) {
      this.conn.send(payload);
    }
  }

  sendStateSync(sanitizedState) {
    this.send({ type: 'STATE_SYNC', state: sanitizedState });
  }

  sendAction(action) {
    this.send({ type: 'ACTION', action });
  }

  sendRematchRequest() {
    this.send({ type: 'REMATCH_REQUEST' });
  }

  destroy() {
    this.destroyed = true;
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    this.conn = null;
    this.peer = null;
  }
}
