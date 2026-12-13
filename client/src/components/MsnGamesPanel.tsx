import { useState, useEffect } from 'react';
import { X, RotateCcw, Trophy } from 'lucide-react';
import { Socket } from 'socket.io-client';

interface MsnGamesPanelProps {
  socket: Socket | null;
  opponentId: string;
  opponentName: string;
  gameType: 'tictactoe' | 'checkers';
  initialTurn: boolean;
  onClose: () => void;
}

// Tablero inicial de Damas (8x8: 'r' = rojas, 'b' = negras)
function createInitialCheckers(): (string | null)[][] {
  return Array.from({ length: 8 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) => {
      if ((r + c) % 2 === 1) {
        if (r < 3) return 'b';
        if (r > 4) return 'r';
      }
      return null;
    })
  );
}

export function MsnGamesPanel({ socket, opponentId, opponentName, gameType, initialTurn, onClose }: MsnGamesPanelProps) {
  const [myTurn, setMyTurn] = useState(initialTurn);
  const [winner, setWinner] = useState<string | null>(null);

  // Estado 3 en Raya
  const [tttBoard, setTttBoard] = useState<(string | null)[]>(Array(9).fill(null));
  const mySymbol = initialTurn ? 'X' : 'O';

  // Estado Damas
  const [checkersBoard, setCheckersBoard] = useState<(string | null)[][]>(createInitialCheckers);
  const [selectedCell, setSelectedCell] = useState<[number, number] | null>(null);
  const myColor = initialTurn ? 'r' : 'b';

  useEffect(() => {
    if (!socket) return;
    const handleMove = (data: { board: unknown; myTurn: boolean; winner?: string }) => {
      if (gameType === 'tictactoe') setTttBoard(data.board as (string | null)[]);
      else setCheckersBoard(data.board as (string | null)[][]);
      setMyTurn(data.myTurn);
      if (data.winner) setWinner(data.winner);
    };
    socket.on('game:move', handleMove);
    return () => { socket.off('game:move', handleMove); };
  }, [socket, gameType]);

  // --- LÓGICA 3 EN RAYA ---
  const checkTttWinner = (b: (string | null)[]) => {
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    for (const [a, c, d] of lines) {
      if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
    }
    return b.includes(null) ? null : 'Empate';
  };

  const handleTttClick = (idx: number) => {
    if (!myTurn || tttBoard[idx] || winner) return;
    const next = [...tttBoard];
    next[idx] = mySymbol;
    const win = checkTttWinner(next);
    const winText = win === 'Empate' ? '¡Empate!' : win ? `¡Ganó ${win}!` : undefined;
    setTttBoard(next);
    setMyTurn(false);
    if (winText) setWinner(winText);
    socket?.emit('game:move', { to: opponentId, board: next, nextTurn: true, winner: winText });
  };

  // --- LÓGICA DAMAS ---
  const handleCheckersClick = (r: number, c: number) => {
    if (!myTurn || winner) return;
    const piece = checkersBoard[r][c];
    if (piece === myColor) {
      setSelectedCell([r, c]);
      return;
    }
    if (selectedCell && !piece && (r + c) % 2 === 1) {
      const [sr, sc] = selectedCell;
      const dr = r - sr;
      const dc = c - sc;
      const dir = myColor === 'r' ? -1 : 1;

      const next = checkersBoard.map((row) => [...row]);
      let valid = false;

      // Movimiento simple diagonal
      if (dr === dir && Math.abs(dc) === 1) {
        next[r][c] = myColor;
        next[sr][sc] = null;
        valid = true;
      }
      // Salto comiendo ficha rival
      else if (dr === dir * 2 && Math.abs(dc) === 2) {
        const mr = sr + dir;
        const mc = sc + dc / 2;
        if (next[mr][mc] && next[mr][mc] !== myColor) {
          next[r][c] = myColor;
          next[sr][sc] = null;
          next[mr][mc] = null;
          valid = true;
        }
      }

      if (valid) {
        const oppColor = myColor === 'r' ? 'b' : 'r';
        const oppLeft = next.flat().filter((p) => p === oppColor).length;
        const winText = oppLeft === 0 ? `¡Ganaron las ${myColor === 'r' ? 'Rojas' : 'Negras'}!` : undefined;
        setCheckersBoard(next);
        setSelectedCell(null);
        setMyTurn(false);
        if (winText) setWinner(winText);
        socket?.emit('game:move', { to: opponentId, board: next, nextTurn: true, winner: winText });
      }
    }
  };

  const resetGame = () => {
    setWinner(null);
    if (gameType === 'tictactoe') {
      const empty = Array(9).fill(null);
      setTttBoard(empty);
      socket?.emit('game:move', { to: opponentId, board: empty, nextTurn: !myTurn });
    } else {
      const init = createInitialCheckers();
      setCheckersBoard(init);
      socket?.emit('game:move', { to: opponentId, board: init, nextTurn: !myTurn });
    }
  };

  return (
    <div className="bg-gradient-to-b from-sky-100 to-white border-b border-sky-300 p-3 flex flex-col items-center gap-2 shadow-inner">
      <div className="w-full flex items-center justify-between">
        <span className="text-xs font-bold text-sky-900 flex items-center gap-1">
          <Trophy className="w-4 h-4 text-amber-500" />
          {gameType === 'tictactoe' ? '3 en Raya MSN' : 'Damas Clásicas MSN'} vs {opponentName}
        </span>
        <div className="flex gap-1">
          <button type="button" onClick={resetGame} title="Reiniciar partida" className="p-1 bg-white border rounded hover:bg-sky-50 cursor-pointer"><RotateCcw className="w-3.5 h-3.5 text-sky-700" /></button>
          <button type="button" onClick={onClose} title="Cerrar juego" className="p-1 bg-white border rounded hover:bg-red-50 cursor-pointer"><X className="w-3.5 h-3.5 text-red-600" /></button>
        </div>
      </div>

      <div className="text-xs font-semibold px-3 py-0.5 rounded-full bg-white border border-sky-200 text-sky-800">
        {winner ? winner : myTurn ? `🟢 Tu turno (${gameType === 'tictactoe' ? mySymbol : myColor === 'r' ? 'Rojas' : 'Negras'})` : `⏳ Turno de ${opponentName}...`}
      </div>

      {gameType === 'tictactoe' ? (
        <div className="grid grid-cols-3 gap-1.5 bg-sky-300 p-1.5 rounded-lg">
          {tttBoard.map((cell, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => handleTttClick(idx)}
              className="w-14 h-14 bg-white hover:bg-sky-50 rounded font-extrabold text-2xl flex items-center justify-center shadow-sm cursor-pointer text-sky-700"
            >
              {cell}
            </button>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-8 border-2 border-sky-800 rounded overflow-hidden">
          {checkersBoard.map((row, r) =>
            row.map((cell, c) => {
              const isDark = (r + c) % 2 === 1;
              const isSelected = selectedCell?.[0] === r && selectedCell?.[1] === c;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleCheckersClick(r, c)}
                  className={`w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center ${isDark ? 'bg-sky-700' : 'bg-sky-100'} ${isSelected ? 'ring-2 ring-amber-400 z-10' : ''}`}
                >
                  {cell && (
                    <span className={`w-6 h-6 rounded-full shadow-md border-2 ${cell === 'r' ? 'bg-red-500 border-red-200' : 'bg-slate-900 border-slate-500'}`} />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
