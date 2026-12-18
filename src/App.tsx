import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { loadSavedRecords, RacingGameEngine } from './game/engine';
import { CarLivery, HudTelemetry, PLAYER_LIVERIES, SavedRecords } from './game/types';

const INITIAL_HUD: HudTelemetry = {
  phase: 'title',
  speedKmh: 0,
  rpmRatio: 0,
  gear: 1,
  nitro: 100,
  driftCharge: 0,
  isDrifting: false,
  isBoosting: false,
  isOffTrack: false,
  wrongWay: false,
  position: 4,
  totalCars: 4,
  lap: 1,
  totalLaps: 3,
  raceTimeMs: 0,
  currentLapMs: 0,
  bestLapMs: null,
  lastLapMs: null,
  countdownValue: 3,
  bannerText: null,
  cameraMode: 'chase',
  carDots: [],
  standings: [],
  newLapRecord: false,
  newRaceRecord: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingGameEngine | null>(null);

  const [hud, setHud] = useState<HudTelemetry>(INITIAL_HUD);
  const [minimapPath, setMinimapPath] = useState<Array<{ x: number; y: number }>>([]);
  const [selectedLivery, setSelectedLivery] = useState<CarLivery>(PLAYER_LIVERIES[0]);
  const [totalLaps, setTotalLaps] = useState<number>(3);
  const [muted, setMuted] = useState<boolean>(false);
  const [savedRecords, setSavedRecords] = useState<SavedRecords>(() => loadSavedRecords());

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RacingGameEngine(container, (telemetry) => {
      setHud(telemetry);
      if ((telemetry.phase === 'finished' || telemetry.phase === 'title') && engineRef.current) {
        setSavedRecords(engineRef.current.getSavedRecords());
      }
    });

    engineRef.current = engine;
    setMinimapPath(engine.getMinimapPath());
    setSavedRecords(engine.getSavedRecords());

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleSelectLivery = useCallback((livery: CarLivery) => {
    setSelectedLivery(livery);
    engineRef.current?.setPlayerLivery(livery);
  }, []);

  const handleSelectLaps = useCallback((laps: number) => {
    setTotalLaps(laps);
    engineRef.current?.setTotalLaps(laps);
  }, []);

  const handleStartRace = useCallback(() => {
    engineRef.current?.startRace();
  }, []);

  const handlePause = useCallback(() => {
    engineRef.current?.pauseRace();
  }, []);

  const handleResume = useCallback(() => {
    engineRef.current?.resumeRace();
  }, []);

  const handleRestart = useCallback(() => {
    engineRef.current?.startRace();
  }, []);

  const handleReturnTitle = useCallback(() => {
    engineRef.current?.returnToTitle();
  }, []);

  const handleToggleMute = useCallback(() => {
    if (!engineRef.current) return;
    const isNowMuted = engineRef.current.toggleMute();
    setMuted(isNowMuted);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.repeat && e.code === 'KeyM') {
        handleToggleMute();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleToggleMute]);

  const handleCycleCamera = useCallback(() => {
    engineRef.current?.cycleCamera();
  }, []);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#0b0e14]">
      {/* Isolated WebGL canvas container — never re-rendered by HUD state */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      <GameHud
        hud={hud}
        minimapPath={minimapPath}
        selectedLivery={selectedLivery}
        totalLaps={totalLaps}
        muted={muted}
        savedRecords={savedRecords}
        onSelectLivery={handleSelectLivery}
        onSelectLaps={handleSelectLaps}
        onStartRace={handleStartRace}
        onPause={handlePause}
        onResume={handleResume}
        onRestart={handleRestart}
        onReturnTitle={handleReturnTitle}
        onToggleMute={handleToggleMute}
        onCycleCamera={handleCycleCamera}
      />
    </div>
  );
}
