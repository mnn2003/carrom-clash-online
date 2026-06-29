import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { getLocalUid } from "@/lib/firebase";
import {
  subscribeRoom,
  submitShot,
  commitShotResult,
  type RoomState,
  type Player,
  type ShotPayload,
} from "@/lib/carrom/game";
import { initialCoins, type Piece, BOARD } from "@/lib/carrom/physics";
import { CarromBoard } from "@/components/CarromBoard";

export const Route = createFileRoute("/game/$roomId")({
  head: () => ({
    meta: [
      { title: "Carrom — In Game" },
      { name: "description", content: "Live carrom match." },
    ],
  }),
  component: GameView,
});

function GameView() {
  const { roomId } = Route.useParams();
  const [room, setRoom] = useState<RoomState | null>(null);
  const [me, setMe] = useState<{ uid: string; player: Player | null }>({ uid: "", player: null });
  const [status, setStatus] = useState("Connecting…");
  const lastPlayedSeqRef = useRef(0);
  const playShotRef = useRef<
    | ((shot: { strikerX: number; strikerY: number; angle: number; power: number }) => Promise<{
        final: Piece[];
        pocketed: Piece[];
      }>)
    | null
  >(null);

  // Auth + role detection
  useEffect(() => {
    const uid = getLocalUid();
    const unsub = subscribeRoom(roomId, (r) => {
      if (!r) {
        setStatus("Room not found");
        return;
      }
      setRoom(r);
      setMe((cur) => {
        if (cur.player) return cur;
        const p: Player | null =
          r.players.p1?.id === uid ? "p1" : r.players.p2?.id === uid ? "p2" : null;
        return { uid, player: p };
      });
    });
    return () => {
      if (unsub) unsub();
    };
  }, [roomId]);

  // When a shot arrives that we haven't played, animate it locally
  useEffect(() => {
    if (!room || !room.shot || !me.player) return;
    if (room.shotSeq <= lastPlayedSeqRef.current) return;
    const shot = room.shot;
    lastPlayedSeqRef.current = room.shotSeq;
    const play = playShotRef.current;
    if (!play) return;
    play({
      strikerX: shot.strikerX,
      strikerY: shot.strikerY,
      angle: shot.angle,
      power: shot.power,
    }).then(({ final, pocketed }) => {
      // Only the shooter commits the result (avoids race)
      if (shot.by === me.player) {
        commitResult(room, shot.by, final, pocketed);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.shotSeq, me.player]);

  async function handleShoot(shot: { strikerX: number; strikerY: number; angle: number; power: number }) {
    if (!room || !me.player) return;
    if (room.turn !== me.player) return;
    const payload: ShotPayload = {
      by: me.player,
      strikerX: shot.strikerX,
      strikerY: shot.strikerY,
      angle: shot.angle,
      power: shot.power,
      ts: Date.now(),
    };
    await submitShot(roomId, payload, room.shotSeq);
  }

  function commitResult(r: RoomState, by: Player, final: Piece[], pocketed: Piece[]) {
    const ownColor = by === "p1" ? "white" : "black";
    const oppColor = by === "p1" ? "black" : "white";
    const pocketedOwn = pocketed.filter((p) => p.type === ownColor).length;
    const pocketedOpp = pocketed.filter((p) => p.type === oppColor).length;
    const queenPocketed = pocketed.some((p) => p.type === "queen");
    const strikerPocketed = pocketed.some((p) => p.type === "striker");

    const scores = { ...r.scores };
    let coins = final;
    let queenPocketedBy: Player | null = r.queenPocketedBy ?? null;
    let message = "";

    // Queen handling
    if (queenPocketed) {
      if (pocketedOwn > 0) {
        // Covered immediately
        scores[by] += 3;
        queenPocketedBy = null;
        message = `${r.players[by]?.name} pocketed the Queen and covered it! +3`;
      } else {
        // Queen returns to center next shot
        coins = coins.map((c) =>
          c.type === "queen"
            ? { ...c, x: BOARD / 2, y: BOARD / 2, vx: 0, vy: 0, pocketed: false }
            : c,
        );
        message = `Queen uncovered — returned to center.`;
      }
    } else if (queenPocketedBy === by && pocketedOwn > 0) {
      // covered on next shot
      scores[by] += 3;
      queenPocketedBy = null;
      message = `Queen covered! +3`;
    } else if (queenPocketedBy === by && pocketedOwn === 0) {
      // failed to cover — return queen
      coins = coins.map((c) =>
        c.type === "queen"
          ? { ...c, x: BOARD / 2, y: BOARD / 2, vx: 0, vy: 0, pocketed: false }
          : c,
      );
      queenPocketedBy = null;
      message = `Failed to cover Queen — returned to center.`;
    }

    scores[by] += pocketedOwn;
    // pocketing opp color gives opp a point (helps them)
    scores[by === "p1" ? "p2" : "p1"] += pocketedOpp;

    // Foul: striker pocketed → lose a coin (return one own back to center if any), lose turn
    let keepTurn = false;
    if (strikerPocketed) {
      // refund: turn one already-pocketed-during-this-shot own coin back (cancel)? simpler: -1 score (min 0)
      scores[by] = Math.max(0, scores[by] - 1);
      message = `Foul: striker pocketed. -1 point.`;
      keepTurn = false;
    } else if (pocketedOwn > 0 && pocketedOpp === 0) {
      keepTurn = true;
    } else if (pocketedOwn === 0 && pocketedOpp === 0 && !queenPocketed) {
      keepTurn = false;
      if (!message) message = `${r.players[by]?.name} missed.`;
    } else if (pocketedOpp > 0 && pocketedOwn === 0) {
      keepTurn = false;
      message = `${r.players[by]?.name} pocketed opponent's coin.`;
    } else if (pocketedOwn > 0 && pocketedOpp > 0) {
      keepTurn = true;
    } else if (queenPocketed && pocketedOwn > 0) {
      keepTurn = true;
    }

    const nextTurn: Player = keepTurn ? by : by === "p1" ? "p2" : "p1";

    // Check win
    const remainingOwn = coins.filter((c) => c.type === ownColor && !c.pocketed).length;
    const oppRemaining = coins.filter(
      (c) => c.type === (by === "p1" ? "black" : "white") && !c.pocketed,
    ).length;
    let winner: Player | null = null;
    let nextStatus = r.status;
    if (remainingOwn === 0 && queenPocketedBy !== by) {
      winner = by;
      nextStatus = "ended";
      message = `🏆 ${r.players[by]?.name} wins!`;
    } else if (oppRemaining === 0) {
      const opp: Player = by === "p1" ? "p2" : "p1";
      if (queenPocketedBy !== opp) {
        winner = opp;
        nextStatus = "ended";
        message = `🏆 ${r.players[opp]?.name} wins!`;
      }
    }

    if (!message) {
      message = `${r.players[nextTurn]?.name}'s turn`;
    } else if (!winner) {
      message += ` — ${r.players[nextTurn]?.name}'s turn`;
    }

    commitShotResult(roomId, {
      coins,
      turn: nextTurn,
      scores,
      queenPocketedBy,
      winner,
      status: nextStatus,
      message,
    }).catch(console.error);
  }

  async function rematch() {
    if (!room) return;
    await commitShotResult(roomId, {
      coins: initialCoins(),
      turn: "p1",
      scores: { p1: 0, p2: 0 },
      queenPocketedBy: null,
      winner: null,
      status: "playing",
      message: `${room.players.p1?.name}'s turn`,
    });
  }

  if (!room) {
    return (
      <div className="game-wrap">
        <div className="game-info">{status}</div>
        <style>{baseCss}</style>
      </div>
    );
  }

  const myTurn = me.player !== null && room.turn === me.player && room.status === "playing";
  const myName = me.player ? room.players[me.player]?.name : "Spectator";
  const oppPlayer: Player | null = me.player === "p1" ? "p2" : me.player === "p2" ? "p1" : null;
  const oppName = oppPlayer ? room.players[oppPlayer]?.name : "—";
  const myColor: "white" | "black" = me.player === "p2" ? "black" : "white";
  const oppColor: "white" | "black" = myColor === "white" ? "black" : "white";
  const myRemaining = room.coins.filter((c) => c.type === myColor && !c.pocketed).length;
  const oppRemaining = room.coins.filter((c) => c.type === oppColor && !c.pocketed).length;
  const myPocketed = 9 - myRemaining;
  const oppPocketed = 9 - oppRemaining;

  return (
    <div className="game-wrap">
      <div className="game-top">
        <div className="scoreboard">
          <div className={`pp ${room.turn === me.player ? "active" : ""}`}>
            <span className={`dot ${myColor}`} title={`Your coins: ${myColor}`} />
            <div className="pp-info">
              <div className="pp-name">You · {myName ?? "—"}</div>
              <div className="pp-sub">{myPocketed}/9 pocketed</div>
            </div>
            <strong>{me.player ? room.scores[me.player] : 0}</strong>
          </div>
          <div className={`pp ${oppPlayer && room.turn === oppPlayer ? "active" : ""}`}>
            <span className={`dot ${oppColor}`} title={`Opponent coins: ${oppColor}`} />
            <div className="pp-info">
              <div className="pp-name">{oppName ?? "Waiting…"}</div>
              <div className="pp-sub">{oppPocketed}/9 pocketed</div>
            </div>
            <strong>{oppPlayer ? room.scores[oppPlayer] : 0}</strong>
          </div>
        </div>
        <div className="room-pill">
          Room <strong>{room.code}</strong>
          <button
            className="copy-btn"
            onClick={() => navigator.clipboard.writeText(room.code)}
            title="Copy code"
          >
            ⧉
          </button>
        </div>
      </div>

      <div className="message">
        {room.message}
        {room.queenPocketedBy && (
          <span className="queen-tag"> · Queen pending cover by {room.players[room.queenPocketedBy]?.name}</span>
        )}
      </div>

      <div className="board-holder">
        <CarromBoard
          coins={room.coins}
          myTurn={myTurn}
          player={me.player ?? "p1"}
          myColor={myColor}
          onShoot={handleShoot}
          playShotRef={playShotRef}
        />
      </div>

      <div className="your-color-legend">
        Your coins are <strong>{myColor}</strong> (highlighted with a gold ring)
      </div>


      <div className="game-bottom">
        {room.status === "waiting" && (
          <div className="hint">Share room code <strong>{room.code}</strong> with a friend.</div>
        )}
        {room.status === "ended" && (
          <button className="rematch" onClick={rematch}>
            Rematch
          </button>
        )}
        <Link to="/" className="leave">
          Leave
        </Link>
      </div>

      <style>{baseCss}</style>
    </div>
  );
}

const baseCss = `
  .game-wrap{min-height:100vh;background:radial-gradient(ellipse at top,#3b2412 0%,#1a0e05 70%);
    display:flex;flex-direction:column;align-items:center;padding:16px;font-family:system-ui,sans-serif;color:#f5e0b8;gap:12px;}
  .game-top{width:100%;max-width:620px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;}
  .scoreboard{display:flex;gap:8px;flex:1;}
  .pp{background:rgba(245,224,184,0.1);border:2px solid transparent;padding:8px 12px;border-radius:10px;
    display:flex;align-items:center;gap:10px;font-size:13px;flex:1;}
  .pp.active{border-color:#c0392b;background:rgba(192,57,43,0.25);box-shadow:0 0 0 2px rgba(255,210,74,0.25);}
  .pp-info{display:flex;flex-direction:column;line-height:1.15;flex:1;}
  .pp-name{font-weight:600;color:#fff;}
  .pp-sub{font-size:11px;color:#e6c98a;}
  .pp strong{margin-left:auto;font-size:22px;color:#ffd24a;font-variant-numeric:tabular-nums;}
  .dot{width:18px;height:18px;border-radius:50%;display:inline-block;border:2px solid #5a3414;flex-shrink:0;}
  .dot.white{background:#fafaf2;}
  .dot.black{background:#1a1208;}
  .your-color-legend{font-size:12px;color:#e6c98a;}
  .your-color-legend strong{color:#ffd24a;text-transform:capitalize;}
  .queen-tag{color:#ffd24a;font-weight:500;margin-left:6px;}
  .room-pill{background:#5a3414;padding:8px 14px;border-radius:10px;font-size:13px;display:flex;align-items:center;gap:8px;}
  .room-pill strong{font-family:ui-monospace,monospace;letter-spacing:2px;color:#fff;}
  .copy-btn{background:transparent;border:none;color:#f5e0b8;cursor:pointer;font-size:16px;padding:0 4px;}
  .message{font-size:15px;font-weight:600;background:rgba(0,0,0,0.3);padding:8px 16px;border-radius:8px;text-align:center;}
  .board-holder{display:flex;justify-content:center;align-items:center;}
  .game-bottom{display:flex;gap:12px;align-items:center;}
  .hint{color:#e6c98a;font-size:13px;}
  .hint strong{font-family:ui-monospace,monospace;color:#fff;font-size:16px;}
  .rematch{background:#c0392b;color:#fff;border:none;padding:10px 24px;border-radius:8px;font-weight:700;cursor:pointer;}
  .leave{color:#e6c98a;text-decoration:none;padding:10px 16px;border:1px solid #7a4a1f;border-radius:8px;font-size:13px;}
  .game-info{color:#f5e0b8;font-size:18px;margin-top:40vh;}
`;
