export type GamePhase = 'title' | 'countdown' | 'playing' | 'paused' | 'finished';

export type CameraMode = 'chase' | 'far' | 'hood';

export interface CarLivery {
  id: string;
  name: string;
  primaryHex: string;
  accentHex: string;
  number: string;
}

export const PLAYER_LIVERIES: CarLivery[] = [
  { id: 'crimson', name: 'Crimson Corsa', primaryHex: '#d92626', accentHex: '#f8fafc', number: '07' },
  { id: 'cobalt', name: 'Cobalt Apex', primaryHex: '#1d6ce0', accentHex: '#facc15', number: '12' },
  { id: 'emerald', name: 'Emerald GT', primaryHex: '#0d9464', accentHex: '#e2e8f0', number: '24' },
  { id: 'amber', name: 'Amber Spec', primaryHex: '#e07a16', accentHex: '#18181b', number: '88' },
];

export interface MinimapCarDot {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  color: string;
  isPlayer: boolean;
}

export interface RaceStandingsEntry {
  id: string;
  name: string;
  color: string;
  isPlayer: boolean;
  position: number;
  totalTimeMs: number;
  bestLapMs: number | null;
  finished: boolean;
}

export interface HudTelemetry {
  phase: GamePhase;
  speedKmh: number;
  rpmRatio: number; // 0..1
  gear: number; // 1..6
  nitro: number; // 0..100
  driftCharge: number; // 0..1
  isDrifting: boolean;
  isBoosting: boolean;
  isOffTrack: boolean;
  wrongWay: boolean;
  position: number; // 1..4
  totalCars: number;
  lap: number; // 1..totalLaps
  totalLaps: number;
  raceTimeMs: number;
  currentLapMs: number;
  bestLapMs: number | null;
  lastLapMs: number | null;
  countdownValue: number; // 3, 2, 1, 0 (GO)
  bannerText: string | null;
  cameraMode: CameraMode;
  carDots: MinimapCarDot[];
  standings: RaceStandingsEntry[];
  newLapRecord: boolean;
  newRaceRecord: boolean;
}

export interface SavedRecords {
  bestLapMs: number | null;
  bestRaceMs3: number | null;
  bestRaceMs5: number | null;
}
