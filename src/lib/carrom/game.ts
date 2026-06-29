import { ref, set, get, onValue, update } from "firebase/database";
import { getDb } from "../firebase";
import { initialCoins, type Piece } from "./physics";

export type Player = "p1" | "p2";

export interface ShotPayload {
  by: Player;
  strikerX: number;
  strikerY: number;
  angle: number;
  power: number;
  ts: number;
}

export interface RoomState {
  code: string;
  createdAt: number;
  status: "waiting" | "playing" | "ended";
  players: {
    p1?: { id: string; name: string };
    p2?: { id: string; name: string };
  };
  turn: Player;
  coins: Piece[];
  scores: { p1: number; p2: number };
  shot?: ShotPayload | null;
  shotSeq: number;
  queenPocketedBy?: Player | null;
  winner?: Player | null;
  message?: string;
}

export function newRoomCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 5; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

async function roomRef(code: string) {
  const db = await getDb();
  return ref(db, `rooms/${code}`);
}

export async function createRoom(code: string, hostId: string, hostName: string) {
  const state: RoomState = {
    code,
    createdAt: Date.now(),
    status: "waiting",
    players: { p1: { id: hostId, name: hostName } },
    turn: "p1",
    coins: initialCoins(),
    scores: { p1: 0, p2: 0 },
    shot: null,
    shotSeq: 0,
    queenPocketedBy: null,
    winner: null,
    message: "Waiting for opponent…",
  };
  await set(await roomRef(code), state);
}

export async function joinRoom(code: string, userId: string, name: string): Promise<Player | null> {
  const r = await roomRef(code);
  const snap = await get(r);
  if (!snap.exists()) return null;
  const room = snap.val() as RoomState;
  if (room.players.p1?.id === userId) return "p1";
  if (room.players.p2?.id === userId) return "p2";
  if (!room.players.p2) {
    await update(r, {
      "players/p2": { id: userId, name },
      status: "playing",
      message: `${room.players.p1?.name} vs ${name} — ${room.players.p1?.name}'s turn`,
    });
    return "p2";
  }
  return null;
}

export function subscribeRoom(code: string, cb: (room: RoomState | null) => void) {
  let unsub: (() => void) | null = null;
  let cancelled = false;
  roomRef(code).then((r) => {
    if (cancelled) return;
    unsub = onValue(r, (snap) => cb(snap.exists() ? (snap.val() as RoomState) : null));
  });
  return () => {
    cancelled = true;
    if (unsub) unsub();
  };
}

export async function submitShot(code: string, shot: ShotPayload, prevSeq: number) {
  await update(await roomRef(code), { shot, shotSeq: prevSeq + 1 });
}

export async function commitShotResult(
  code: string,
  next: Partial<RoomState> & { coins: Piece[]; turn: Player; scores: { p1: number; p2: number } },
) {
  await update(await roomRef(code), { ...next, shot: null });
}
