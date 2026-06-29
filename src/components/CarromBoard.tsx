import { useEffect, useRef, useState } from "react";
import {
  BOARD,
  PLAY_MIN,
  PLAY_MAX,
  POCKETS,
  POCKET_R,
  STRIKER_R,
  COIN_R,
  step,
  type Piece,
} from "@/lib/carrom/physics";

interface Props {
  coins: Piece[];
  myTurn: boolean;
  player: "p1" | "p2"; // p1 sits bottom, p2 sits top (board flipped for p2)
  myColor: "white" | "black";
  onShoot: (shot: { strikerX: number; strikerY: number; angle: number; power: number }) => void;
  // when a remote shot arrives, parent calls playShot via ref
  playShotRef: React.MutableRefObject<
    | ((shot: { strikerX: number; strikerY: number; angle: number; power: number }) => Promise<{
        final: Piece[];
        pocketed: Piece[];
      }>)
    | null
  >;
}

const STRIKER_LINE_Y_P1 = PLAY_MAX - 60; // bottom line
const STRIKER_LINE_Y_P2 = PLAY_MIN + 60; // top line

export function CarromBoard({ coins, myTurn, player, myColor, onShoot, playShotRef }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number | null>(null);
  // local mutable pieces for animation
  const livePiecesRef = useRef<Piece[]>(coins.map((c) => ({ ...c })));
  const latestCoinsRef = useRef<Piece[]>(coins.map((c) => ({ ...c })));
  const latestUiRef = useRef({ myTurn, player });
  const animatingRef = useRef(false);

  // striker placement & aim state
  const lineY = player === "p1" ? STRIKER_LINE_Y_P1 : STRIKER_LINE_Y_P2;
  const [strikerX, setStrikerX] = useState(BOARD / 2);
  const [aim, setAim] = useState<{ angle: number; power: number } | null>(null);
  const strikerXRef = useRef(strikerX);
  const aimRef = useRef<typeof aim>(aim);
  const draggingStriker = useRef(false);
  const aiming = useRef(false);

  useEffect(() => {
    latestCoinsRef.current = coins.map((c) => ({ ...c }));
  }, [coins]);

  useEffect(() => {
    latestUiRef.current = { myTurn, player };
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTurn, player]);

  useEffect(() => {
    strikerXRef.current = strikerX;
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strikerX]);

  useEffect(() => {
    aimRef.current = aim;
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aim]);

  // expose playShot to parent
  useEffect(() => {
    playShotRef.current = (shot) => {
      return new Promise((resolve) => {
        // add striker
        const speed = shot.power;
        const striker: Piece = {
          id: "striker",
          type: "striker",
          x: shot.strikerX,
          y: shot.strikerY,
          vx: Math.cos(shot.angle) * speed,
          vy: Math.sin(shot.angle) * speed,
          r: STRIKER_R,
          pocketed: false,
        };
        livePiecesRef.current = [...latestCoinsRef.current.map((c) => ({ ...c })), striker];
        animatingRef.current = true;
        const pocketedAll: Piece[] = [];
        const tick = () => {
          // up to 3 physics steps per frame for snappier sim
          for (let i = 0; i < 2; i++) {
            const r = step(livePiecesRef.current);
            pocketedAll.push(...r.pocketedThisStep);
            if (r.settled) {
              animatingRef.current = false;
              const final = livePiecesRef.current.filter((p) => p.id !== "striker");
              livePiecesRef.current = final.map((p) => ({ ...p }));
              draw();
              resolve({ final, pocketed: pocketedAll });
              return;
            }
          }
          draw();
          animRef.current = requestAnimationFrame(tick);
        };
        tick();
      });
    };
    return () => {
      playShotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // sync coins when not animating
  useEffect(() => {
    if (!animatingRef.current) {
      livePiecesRef.current = coins.map((c) => ({ ...c }));
      draw();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [coins]);

  function toBoardCoords(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = canvasRef.current!;
    const rect = c.getBoundingClientRect();
    const sx = (e.clientX - rect.left) / rect.width;
    const sy = (e.clientY - rect.top) / rect.height;
    let x = sx * BOARD;
    let y = sy * BOARD;
    if (player === "p2") {
      // board flipped for p2
      x = BOARD - x;
      y = BOARD - y;
    }
    return { x, y };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!myTurn || animatingRef.current) return;
    const { x, y } = toBoardCoords(e);
    // if click near striker → start aim; if on the line → place striker
    const dStriker = Math.hypot(x - strikerX, y - lineY);
    if (dStriker < STRIKER_R + 6) {
      aiming.current = true;
      (e.target as Element).setPointerCapture(e.pointerId);
      updateAim(x, y);
    } else if (Math.abs(y - lineY) < 20) {
      const clamped = Math.max(PLAY_MIN + STRIKER_R, Math.min(PLAY_MAX - STRIKER_R, x));
      setStrikerX(clamped);
      draggingStriker.current = true;
      (e.target as Element).setPointerCapture(e.pointerId);
    }
  }

  function updateAim(px: number, py: number) {
    const dx = px - strikerX;
    const dy = py - lineY;
    const dist = Math.hypot(dx, dy);
    if (dist < 5) {
      setAim(null);
      return;
    }
    // shooting AWAY from drag (pull-back)
    const angle = Math.atan2(-dy, -dx);
    const power = Math.min(18, dist / 12);
    setAim({ angle, power });
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (animatingRef.current) return;
    const { x, y } = toBoardCoords(e);
    if (draggingStriker.current) {
      const clamped = Math.max(PLAY_MIN + STRIKER_R, Math.min(PLAY_MAX - STRIKER_R, x));
      setStrikerX(clamped);
    } else if (aiming.current) {
      updateAim(x, y);
    }
  }

  function onPointerUp() {
    if (aiming.current && aim && aim.power > 1) {
      onShoot({ strikerX, strikerY: lineY, angle: aim.angle, power: aim.power });
    }
    draggingStriker.current = false;
    aiming.current = false;
    setAim(null);
  }

  function draw() {
    const c = canvasRef.current;
    if (!c) return;
    const currentPlayer = latestUiRef.current.player;
    const currentMyTurn = latestUiRef.current.myTurn;
    const currentLineY = currentPlayer === "p1" ? STRIKER_LINE_Y_P1 : STRIKER_LINE_Y_P2;
    const currentStrikerX = strikerXRef.current;
    const currentAim = aimRef.current;
    const ctx = c.getContext("2d")!;
    ctx.save();
    // device pixel ratio
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== BOARD * dpr || c.height !== BOARD * dpr) {
      c.width = BOARD * dpr;
      c.height = BOARD * dpr;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // flip for p2 perspective
    if (currentPlayer === "p2") {
      ctx.translate(BOARD, BOARD);
      ctx.rotate(Math.PI);
    }

    // wood frame
    const grad = ctx.createLinearGradient(0, 0, BOARD, BOARD);
    grad.addColorStop(0, "#8a5523");
    grad.addColorStop(1, "#5a3414");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, BOARD, BOARD);
    // inner playfield
    ctx.fillStyle = "#f5e0b8";
    ctx.fillRect(PLAY_MIN, PLAY_MIN, PLAY_MAX - PLAY_MIN, PLAY_MAX - PLAY_MIN);

    // decorative center circles & cross
    ctx.strokeStyle = "rgba(120,70,30,0.6)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(BOARD / 2, BOARD / 2, 90, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(BOARD / 2, BOARD / 2, 25, 0, Math.PI * 2);
    ctx.fillStyle = "#e94f4f";
    ctx.fill();
    ctx.stroke();
    // diagonal arrows in corners (decorative)
    ctx.strokeStyle = "rgba(120,70,30,0.4)";
    const corners = [
      [PLAY_MIN + 30, PLAY_MIN + 30],
      [PLAY_MAX - 30, PLAY_MIN + 30],
      [PLAY_MIN + 30, PLAY_MAX - 30],
      [PLAY_MAX - 30, PLAY_MAX - 30],
    ] as const;
    for (const [x, y] of corners) {
      ctx.beginPath();
      ctx.arc(x, y, 14, 0, Math.PI * 2);
      ctx.stroke();
    }

    // baseline lines (both players)
    ctx.strokeStyle = "rgba(120,70,30,0.7)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(PLAY_MIN + 60, STRIKER_LINE_Y_P1);
    ctx.lineTo(PLAY_MAX - 60, STRIKER_LINE_Y_P1);
    ctx.moveTo(PLAY_MIN + 60, STRIKER_LINE_Y_P2);
    ctx.lineTo(PLAY_MAX - 60, STRIKER_LINE_Y_P2);
    ctx.stroke();

    // pockets
    for (const pk of POCKETS) {
      ctx.fillStyle = "#1a0e05";
      ctx.beginPath();
      ctx.arc(pk.x, pk.y, POCKET_R, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.15)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // coins
    for (const p of livePiecesRef.current) {
      if (p.pocketed) continue;
      const isMine = p.type === myColor;
      drawCoin(ctx, p, isMine);
    }

    // striker preview (if my turn and not animating)
    if (currentMyTurn && !animatingRef.current) {
      drawCoin(ctx, {
        id: "striker_preview",
        type: "striker",
        x: currentStrikerX,
        y: currentLineY,
        vx: 0,
        vy: 0,
        r: STRIKER_R,
        pocketed: false,
      });
      if (currentAim) {
        // aim line
        ctx.strokeStyle = "rgba(255,255,255,0.8)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(currentStrikerX, currentLineY);
        const len = 50 + currentAim.power * 8;
        ctx.lineTo(
          currentStrikerX + Math.cos(currentAim.angle) * len,
          currentLineY + Math.sin(currentAim.angle) * len,
        );
        ctx.stroke();
        ctx.setLineDash([]);
        // power bar
        ctx.fillStyle = `rgba(255,${Math.max(0, 200 - currentAim.power * 10)},0,0.9)`;
        ctx.fillRect(currentStrikerX - 40, currentLineY + 30, (currentAim.power / 18) * 80, 6);
        ctx.strokeStyle = "rgba(0,0,0,0.5)";
        ctx.strokeRect(currentStrikerX - 40, currentLineY + 30, 80, 6);
      }
    }
    ctx.restore();
  }

  function drawCoin(ctx: CanvasRenderingContext2D, p: Piece, isMine = false) {
    // ownership glow ring (drawn underneath)
    if (isMine && p.type !== "striker") {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r + 4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,215,90,0.35)";
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    let fill = "#fff";
    let stroke = "#888";
    if (p.type === "black") {
      fill = "#1a1208";
      stroke = "#000";
    } else if (p.type === "queen") {
      fill = "#c0392b";
      stroke = "#7a1f12";
    } else if (p.type === "striker") {
      fill = "#e8dfcd";
      stroke = "#5a3414";
    } else {
      fill = "#fafaf2";
      stroke = "#8a8a7a";
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = isMine && p.type !== "striker" ? 3 : 2;
    ctx.strokeStyle = isMine && p.type !== "striker" ? "#ffd24a" : stroke;
    ctx.stroke();
    // shine
    ctx.beginPath();
    ctx.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255,255,255,0.35)";
    ctx.fill();
  }

  useEffect(() => {
    draw();
    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{
        width: "min(90vw, 90vh, 600px)",
        height: "min(90vw, 90vh, 600px)",
        touchAction: "none",
        borderRadius: 12,
        boxShadow: "0 20px 50px rgba(0,0,0,0.5)",
        cursor: myTurn ? "pointer" : "default",
      }}
    />
  );
}
