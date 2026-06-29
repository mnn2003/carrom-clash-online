import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getLocalUid } from "@/lib/firebase";
import { createRoom, newRoomCode, joinRoom } from "@/lib/carrom/game";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Carrom Online — 2-Player Multiplayer" },
      { name: "description", content: "Play classic carrom online with a friend. Anonymous, room code, no signup." },
      { property: "og:title", content: "Carrom Online" },
      { property: "og:description", content: "Play classic carrom online with a friend." },
    ],
  }),
  component: Lobby,
});

function Lobby() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem("carrom_name");
    if (saved) setName(saved);
  }, []);

  async function handleCreate() {
    if (!name.trim()) return setErr("Enter your name");
    setBusy(true);
    setErr(null);
    try {
      const uid = getLocalUid();
      const room = newRoomCode();
      localStorage.setItem("carrom_name", name);
      await createRoom(room, uid, name.trim());
      navigate({ to: "/game/$roomId", params: { roomId: room } });
    } catch (e: any) {
      setErr(e?.message ?? "Failed to create");
      setBusy(false);
    }
  }

  async function handleJoin() {
    const c = code.trim().toUpperCase();
    if (!name.trim()) return setErr("Enter your name");
    if (c.length < 4) return setErr("Enter room code");
    setBusy(true);
    setErr(null);
    try {
      const uid = getLocalUid();
      const res = await joinRoom(c, uid, name.trim());
      if (!res) {
        setErr("Room not found or full");
        setBusy(false);
        return;
      }
      localStorage.setItem("carrom_name", name);
      navigate({ to: "/game/$roomId", params: { roomId: c } });
    } catch (e: any) {
      setErr(e?.message ?? "Failed to join");
      setBusy(false);
    }
  }

  return (
    <div className="lobby-wrap">
      <div className="lobby-card">
        <h1 className="lobby-title">Carrom</h1>
        <p className="lobby-sub">Online 2-player · Room code · No signup</p>

        <label className="lobby-label">Your name</label>
        <input
          className="lobby-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Player"
          maxLength={20}
        />

        <button className="lobby-btn primary" disabled={busy} onClick={handleCreate}>
          Create new game
        </button>

        <div className="lobby-divider"><span>or join</span></div>

        <input
          className="lobby-input mono"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="ROOM CODE"
          maxLength={5}
        />
        <button className="lobby-btn" disabled={busy} onClick={handleJoin}>
          Join game
        </button>

        {err && <p className="lobby-err">{err}</p>}
      </div>
      <style>{`
        .lobby-wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;
          background:radial-gradient(ellipse at top,#3b2412 0%,#1a0e05 70%);padding:24px;font-family:system-ui,sans-serif;}
        .lobby-card{background:linear-gradient(180deg,#f5e0b8,#e6c98a);border:6px solid #5a3414;
          border-radius:20px;padding:32px;width:100%;max-width:380px;box-shadow:0 30px 80px rgba(0,0,0,0.6);}
        .lobby-title{margin:0;font-size:48px;color:#2b1810;text-align:center;font-weight:900;letter-spacing:1px;}
        .lobby-sub{margin:4px 0 24px;color:#5a3414;text-align:center;font-size:14px;}
        .lobby-label{display:block;margin:8px 0 6px;color:#2b1810;font-weight:600;font-size:13px;}
        .lobby-input{width:100%;padding:12px 14px;border:2px solid #7a4a1f;border-radius:10px;
          background:#fff8e7;color:#2b1810;font-size:16px;box-sizing:border-box;margin-bottom:12px;}
        .lobby-input.mono{font-family:ui-monospace,monospace;letter-spacing:4px;text-align:center;font-weight:700;}
        .lobby-btn{width:100%;padding:14px;border-radius:10px;border:none;background:#7a4a1f;
          color:#f5e0b8;font-weight:700;font-size:15px;cursor:pointer;margin-bottom:8px;transition:transform .1s;}
        .lobby-btn:hover{transform:translateY(-1px);}
        .lobby-btn.primary{background:#c0392b;color:#fff;}
        .lobby-btn:disabled{opacity:.6;cursor:not-allowed;}
        .lobby-divider{display:flex;align-items:center;color:#7a4a1f;margin:18px 0;font-size:12px;text-transform:uppercase;letter-spacing:1px;}
        .lobby-divider::before,.lobby-divider::after{content:'';flex:1;height:1px;background:#7a4a1f;opacity:.4;}
        .lobby-divider span{padding:0 12px;}
        .lobby-err{color:#c0392b;text-align:center;margin-top:12px;font-size:14px;font-weight:600;}
      `}</style>
    </div>
  );
}
