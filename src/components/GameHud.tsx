import React from 'react';
import { Camera, Pause, Play, RotateCcw, Trophy, Volume2, VolumeX } from 'lucide-react';
import { CarLivery, HudTelemetry, PLAYER_LIVERIES, SavedRecords } from '../game/types';

interface GameHudProps {
  hud: HudTelemetry;
  minimapPath: Array<{ x: number; y: number }>;
  selectedLivery: CarLivery;
  totalLaps: number;
  muted: boolean;
  savedRecords: SavedRecords;
  onSelectLivery: (livery: CarLivery) => void;
  onSelectLaps: (laps: number) => void;
  onStartRace: () => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onReturnTitle: () => void;
  onToggleMute: () => void;
  onCycleCamera: () => void;
}

function formatTime(ms: number | null): string {
  if (ms === null || ms < 0) return '--:--.--';
  const totalSec = ms / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const hundredths = Math.floor((ms % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

function ordinal(n: number): string {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  minimapPath,
  selectedLivery,
  totalLaps,
  muted,
  savedRecords,
  onSelectLivery,
  onSelectLaps,
  onStartRace,
  onPause,
  onResume,
  onRestart,
  onReturnTitle,
  onToggleMute,
  onCycleCamera,
}) => {
  const minimapPolyline = minimapPath
    .map((pt) => `${(pt.x * 120 + 10).toFixed(1)},${(pt.y * 120 + 10).toFixed(1)}`)
    .join(' ');

  // Title Screen
  if (hud.phase === 'title') {
    const bestRecord = totalLaps === 3 ? savedRecords.bestRaceMs3 : savedRecords.bestRaceMs5;
    return (
      <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-6 md:p-9">
        {/* Top Row: Bespoke SVG Brand Lockup in calm negative space + Mute */}
        <div className="flex items-start justify-between">
          <div className="flex flex-col gap-2">
            <svg
              viewBox="0 0 420 96"
              className="w-[300px] md:w-[400px] drop-shadow-[0_6px_18px_rgba(0,0,0,0.65)]"
              aria-label="Apex Circuit"
            >
              {/* Motorsport geometric crest */}
              <polygon points="8,14 38,14 26,46 0,46" fill="#dc2626" />
              <polygon points="44,14 58,14 46,46 32,46" fill="#f8fafc" />
              <text
                x="68"
                y="43"
                fill="#f8fafc"
                fontFamily="system-ui, -apple-system, sans-serif"
                fontWeight="900"
                fontStyle="italic"
                fontSize="38"
                letterSpacing="3"
              >
                APEX CIRCUIT
              </text>
              <rect x="68" y="54" width="320" height="2" fill="#dc2626" />
              <text
                x="68"
                y="75"
                fill="#cbd5e1"
                fontFamily="system-ui, -apple-system, sans-serif"
                fontWeight="700"
                fontSize="13"
                letterSpacing="4.5"
              >
                ALPINE GRAND PRIX · 3D RACING
              </text>
            </svg>

            {(savedRecords.bestLapMs !== null || bestRecord !== null) && (
              <div className="pointer-events-auto inline-flex w-fit items-center gap-4 rounded border border-white/15 bg-[#0c1017]/88 px-3.5 py-1.5 text-xs font-semibold tracking-wider text-slate-200 tabular-nums">
                {savedRecords.bestLapMs !== null && (
                  <span>BEST LAP {formatTime(savedRecords.bestLapMs)}</span>
                )}
                {bestRecord !== null && (
                  <span className="text-amber-400">
                    {totalLaps}-LAP RECORD {formatTime(bestRecord)}
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleMute}
            className="pointer-events-auto flex h-10 w-10 items-center justify-center rounded border border-white/15 bg-[#0c1017]/88 text-slate-200 transition-colors hover:border-white/35 hover:text-white"
            title={muted ? 'Unmute Audio' : 'Mute Audio'}
          >
            {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
        </div>

        {/* Bottom Dock: Livery, Laps, Start CTA & Single Control Hint Line */}
        <div className="flex flex-col items-center gap-3">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-4 rounded-lg border border-white/15 bg-[#0c1017]/90 px-5 py-3.5 shadow-2xl">
            {/* Car Paint Swatches */}
            <div className="flex items-center gap-2.5 border-r border-white/12 pr-4">
              <span className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">
                Livery
              </span>
              <div className="flex items-center gap-2">
                {PLAYER_LIVERIES.map((liv) => {
                  const active = liv.id === selectedLivery.id;
                  return (
                    <button
                      key={liv.id}
                      type="button"
                      onClick={() => onSelectLivery(liv)}
                      title={liv.name}
                      className={`h-7 w-7 rounded-sm border-2 transition-transform ${
                        active
                          ? 'scale-110 border-white shadow-[0_0_0_2px_rgba(255,255,255,0.25)]'
                          : 'border-white/25 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: liv.primaryHex }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Lap Count Toggle */}
            <div className="flex items-center gap-2 border-r border-white/12 pr-4">
              <span className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">
                Distance
              </span>
              {[3, 5].map((laps) => (
                <button
                  key={laps}
                  type="button"
                  onClick={() => onSelectLaps(laps)}
                  className={`rounded px-2.5 py-1 text-xs font-bold tracking-wider transition-colors ${
                    totalLaps === laps
                      ? 'bg-red-600 text-white'
                      : 'bg-white/8 text-slate-300 hover:bg-white/15'
                  }`}
                >
                  {laps} LAPS
                </button>
              ))}
            </div>

            {/* Start Race CTA */}
            <button
              type="button"
              onClick={onStartRace}
              className="flex items-center gap-2 rounded bg-red-600 px-6 py-2 text-sm font-black tracking-widest text-white uppercase shadow-lg transition-colors hover:bg-red-500 active:bg-red-700"
            >
              <Play className="h-4 w-4 fill-current" />
              Start Race
            </button>
          </div>

          {/* Single flat PC control hint line */}
          <div className="rounded bg-[#0c1017]/82 px-4 py-1 text-[11px] font-semibold tracking-wider text-slate-300">
            WASD / Arrows Drive · Space Drift · Shift Nitro · C Camera · R Reset · Esc Pause
          </div>
        </div>
      </div>
    );
  }

  const rpmSegments = 14;
  const litRpm = Math.round(hud.rpmRatio * rpmSegments);

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4 md:p-6">
      {/* Top Perimeter Bar (Low Occlusion) */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Position, Lap & Lap Timers */}
        <div className="flex items-stretch gap-2.5">
          <div className="flex flex-col items-center justify-center rounded border border-white/15 bg-[#0c1017]/88 px-3.5 py-2">
            <span className="text-[10px] font-bold tracking-widest text-slate-400">POS</span>
            <div className="flex items-baseline gap-1 font-black text-white tabular-nums">
              <span className="text-2xl leading-none text-amber-400">
                {ordinal(hud.position)}
              </span>
              <span className="text-xs text-slate-400">/ {hud.totalCars}</span>
            </div>
          </div>

          <div className="flex flex-col justify-center rounded border border-white/15 bg-[#0c1017]/88 px-3.5 py-2 tabular-nums">
            <div className="flex items-baseline gap-3">
              <span className="text-[10px] font-bold tracking-widest text-slate-400">LAP</span>
              <span className="text-lg font-black leading-none text-white">
                {hud.lap} <span className="text-xs font-bold text-slate-400">/ {hud.totalLaps}</span>
              </span>
            </div>
            <div className="mt-1 flex items-center gap-3 text-xs font-bold text-slate-200">
              <span>{formatTime(hud.currentLapMs)}</span>
              {hud.bestLapMs !== null && (
                <span className="text-emerald-400">BEST {formatTime(hud.bestLapMs)}</span>
              )}
            </div>
          </div>
        </div>

        {/* Center-Top Transient Banners & Countdown */}
        <div className="flex flex-col items-center gap-2 pt-1">
          {hud.phase === 'countdown' && (
            <div className="rounded border border-red-500/50 bg-[#0c1017]/92 px-7 py-2.5 text-center shadow-2xl">
              <div className="text-[10px] font-bold tracking-[0.25em] text-red-400 uppercase">
                Lights Out
              </div>
              <div className="text-5xl font-black leading-none text-white tabular-nums">
                {hud.countdownValue > 0 ? hud.countdownValue : 'GO!'}
              </div>
            </div>
          )}

          {hud.bannerText && hud.phase === 'playing' && (
            <div className="rounded border border-amber-400/50 bg-[#0c1017]/92 px-5 py-1.5 text-lg font-black tracking-widest text-amber-300 uppercase shadow-lg">
              {hud.bannerText}
            </div>
          )}

          {hud.wrongWay && hud.phase === 'playing' && (
            <div className="rounded border border-red-500 bg-red-950/95 px-5 py-1.5 text-sm font-black tracking-widest text-red-200 uppercase">
              Wrong Way · Press R to Reset
            </div>
          )}
        </div>

        {/* Top-Right: Minimap + Quick Action Icons */}
        <div className="flex items-start gap-2.5">
          <div className="rounded border border-white/15 bg-[#0c1017]/86 p-1.5">
            <svg viewBox="0 0 140 140" className="h-24 w-24 md:h-28 md:w-28">
              <polyline
                points={minimapPolyline}
                fill="none"
                stroke="#334155"
                strokeWidth="7"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <polyline
                points={minimapPolyline}
                fill="none"
                stroke="#94a3b8"
                strokeWidth="2.5"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {hud.carDots.map((dot) => (
                <circle
                  key={dot.id}
                  cx={dot.x * 120 + 10}
                  cy={dot.y * 120 + 10}
                  r={dot.isPlayer ? 5 : 3.6}
                  fill={dot.isPlayer ? '#facc15' : dot.color}
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
              ))}
            </svg>
          </div>

          <div className="pointer-events-auto flex flex-col gap-1.5">
            <button
              type="button"
              onClick={onPause}
              className="flex h-9 w-9 items-center justify-center rounded border border-white/15 bg-[#0c1017]/88 text-slate-200 transition-colors hover:border-white/35 hover:text-white"
              title="Pause (Esc)"
            >
              <Pause className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCycleCamera}
              className="flex h-9 w-9 items-center justify-center rounded border border-white/15 bg-[#0c1017]/88 text-slate-200 transition-colors hover:border-white/35 hover:text-white"
              title={`Camera: ${hud.cameraMode.toUpperCase()} (C)`}
            >
              <Camera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="flex h-9 w-9 items-center justify-center rounded border border-white/15 bg-[#0c1017]/88 text-slate-200 transition-colors hover:border-white/35 hover:text-white"
              title={muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Perimeter: Speedometer, RPM, Gear, Nitro & Drift Charge */}
      {(hud.phase === 'playing' || hud.phase === 'countdown') && (
        <div className="flex items-end justify-between">
          {/* Subtle surface/camera pill on bottom-left */}
          <div className="hidden rounded border border-white/12 bg-[#0c1017]/82 px-3 py-1.5 text-[11px] font-bold tracking-wider text-slate-300 uppercase sm:flex sm:items-center sm:gap-3">
            <span>CAM: {hud.cameraMode}</span>
            {hud.isOffTrack && <span className="text-amber-400">OFF-TRACK</span>}
          </div>

          {/* Bottom-Right Telemetry Cluster */}
          <div className="ml-auto flex flex-col gap-2 rounded-lg border border-white/15 bg-[#0c1017]/90 px-4 py-3 shadow-xl">
            <div className="flex items-baseline justify-between gap-5">
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-4xl font-black leading-none tracking-tight text-white">
                  {hud.speedKmh}
                </span>
                <span className="text-xs font-bold tracking-widest text-slate-400">KM/H</span>
              </div>
              <div className="flex h-8 w-8 items-center justify-center rounded border border-white/20 bg-white/5 text-sm font-black text-amber-400 tabular-nums">
                {hud.gear}
              </div>
            </div>

            {/* Segmented RPM Tachometer */}
            <div className="flex gap-1">
              {Array.from({ length: rpmSegments }).map((_, idx) => {
                const active = idx < litRpm;
                const colorClass =
                  idx >= 11 ? 'bg-red-500' : idx >= 8 ? 'bg-amber-400' : 'bg-emerald-400';
                return (
                  <div
                    key={idx}
                    className={`h-2 w-2.5 rounded-[1px] ${active ? colorClass : 'bg-white/12'}`}
                  />
                );
              })}
            </div>

            {/* Nitro & Drift Boost Bars */}
            <div className="flex flex-col gap-1.5 pt-0.5">
              <div className="flex items-center gap-2">
                <span className="w-11 text-[10px] font-bold tracking-wider text-sky-300">
                  NITRO
                </span>
                <div className="h-2 flex-1 overflow-hidden rounded-sm bg-white/12">
                  <div
                    className={`h-full transition-[width] duration-75 ${
                      hud.isBoosting ? 'bg-sky-300' : 'bg-sky-500'
                    }`}
                    style={{ width: `${hud.nitro}%` }}
                  />
                </div>
                <span className="w-8 text-right text-[10px] font-bold text-slate-300 tabular-nums">
                  {hud.nitro}%
                </span>
              </div>

              {hud.isDrifting && (
                <div className="flex items-center gap-2">
                  <span className="w-11 text-[10px] font-bold tracking-wider text-amber-300">
                    DRIFT
                  </span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/12">
                    <div
                      className={`h-full ${
                        hud.driftCharge >= 0.45 ? 'bg-amber-400' : 'bg-orange-500'
                      }`}
                      style={{ width: `${Math.round(hud.driftCharge * 100)}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pause Modal */}
      {hud.phase === 'paused' && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-lg border border-white/18 bg-[#0c1017]/95 p-6 shadow-2xl">
            <h2 className="text-center text-2xl font-black tracking-widest text-white uppercase">
              Race Paused
            </h2>
            <p className="mt-1 text-center text-xs font-semibold tracking-wider text-slate-400">
              LAP {hud.lap} / {hud.totalLaps} · {formatTime(hud.raceTimeMs)}
            </p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={onResume}
                className="flex items-center justify-center gap-2 rounded bg-red-600 py-2.5 text-sm font-black tracking-widest text-white uppercase hover:bg-red-500"
              >
                <Play className="h-4 w-4 fill-current" />
                Resume Race
              </button>
              <button
                type="button"
                onClick={onRestart}
                className="flex items-center justify-center gap-2 rounded border border-white/15 bg-white/8 py-2.5 text-sm font-bold tracking-wider text-slate-200 uppercase hover:bg-white/15"
              >
                <RotateCcw className="h-4 w-4" />
                Restart Race
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="rounded border border-white/15 bg-transparent py-2.5 text-sm font-bold tracking-wider text-slate-300 uppercase hover:bg-white/10"
              >
                Back to Grid
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Finish / Results Modal */}
      {hud.phase === 'finished' && (
        <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-black/65 p-4">
          <div className="w-full max-w-md rounded-lg border border-white/18 bg-[#0c1017]/96 p-6 shadow-2xl">
            <div className="flex flex-col items-center text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/15 text-amber-400">
                <Trophy className="h-6 w-6" />
              </div>
              <h2 className="mt-3 text-3xl font-black tracking-wider text-white uppercase">
                {ordinal(hud.position)} Place
              </h2>
              <div className="mt-1 flex items-center gap-3 text-xs font-bold tracking-wider text-slate-300 tabular-nums">
                <span>TOTAL {formatTime(hud.raceTimeMs)}</span>
                {hud.bestLapMs !== null && (
                  <span className="text-emerald-400">BEST LAP {formatTime(hud.bestLapMs)}</span>
                )}
              </div>
              {(hud.newRaceRecord || hud.newLapRecord) && (
                <div className="mt-2 rounded bg-amber-500/20 px-3 py-0.5 text-[11px] font-black tracking-widest text-amber-300 uppercase">
                  {hud.newRaceRecord ? 'New Circuit Record!' : 'New Best Lap Record!'}
                </div>
              )}
            </div>

            {/* Standings Table */}
            <div className="mt-5 divide-y divide-white/10 rounded border border-white/12 bg-black/30">
              {hud.standings.map((entry) => (
                <div
                  key={entry.id}
                  className={`flex items-center justify-between px-3.5 py-2 text-xs font-bold tabular-nums ${
                    entry.isPlayer ? 'bg-white/10 text-amber-300' : 'text-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-6 text-slate-400">{ordinal(entry.position)}</span>
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: entry.color }}
                    />
                    <span>{entry.name}</span>
                  </div>
                  <span className="text-slate-300">
                    {entry.finished ? formatTime(entry.totalTimeMs) : 'RACING'}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={onRestart}
                className="flex flex-1 items-center justify-center gap-2 rounded bg-red-600 py-2.5 text-sm font-black tracking-widest text-white uppercase hover:bg-red-500"
              >
                <RotateCcw className="h-4 w-4" />
                Race Again
              </button>
              <button
                type="button"
                onClick={onReturnTitle}
                className="flex-1 rounded border border-white/15 bg-white/8 py-2.5 text-sm font-bold tracking-wider text-slate-200 uppercase hover:bg-white/15"
              >
                Garage
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
