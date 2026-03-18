import { useRef, useCallback, useState } from 'react';
import { useTapeEngine, TAPE_PRESETS } from '../hooks/useTapeEngine';
import './TapePlayer.css';

function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}

function EffectSlider({ label, value, min, max, step, display, onChange }: SliderProps) {
  return (
    <div className="effect-row">
      <span className="effect-label">{label}</span>
      <input
        type="range"
        className="effect-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
      />
      <span className="effect-value">{display}</span>
    </div>
  );
}

function Reel({ spinning }: { spinning: boolean }) {
  return (
    <div className={`reel ${spinning ? 'spinning' : ''}`}>
      <div className="reel-inner">
        <div className="reel-hub" />
        {[0, 60, 120, 180, 240, 300].map(deg => (
          <div
            key={deg}
            className="reel-spoke"
            style={{ transform: `rotate(${deg}deg)` }}
          />
        ))}
      </div>
    </div>
  );
}

export function TapePlayer() {
  const { playerState, effects, effectsEnabled, loadFile, togglePlay, seek, setVolume, updateEffect, toggleEffects, applyPreset } =
    useTapeEngine();
  const [selectedPreset, setSelectedPreset] = useState('type1');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      try {
        await loadFile(file);
      } catch (e) {
        console.error('ファイル読み込みエラー:', e);
      }
    },
    [loadFile]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      handleFiles(e.dataTransfer.files);
    },
    [handleFiles]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback(() => setIsDragging(false), []);

  const handleSeek = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      seek(parseFloat(e.target.value));
    },
    [seek]
  );

  const progress = playerState.duration > 0
    ? (playerState.currentTime / playerState.duration) * 100
    : 0;

  const displayName = playerState.fileName
    ? playerState.fileName.replace(/\.[^/.]+$/, '')
    : null;

  return (
    <div className="deck-wrapper">
      <div className="deck">
        {/* Header */}
        <div className="deck-header">
          <span className="deck-brand">TAPE PLAYER</span>
          <span className="deck-indicator" data-active={playerState.isPlaying} />
        </div>

        {/* Cassette window */}
        <div
          className={`cassette-window ${isDragging ? 'dragging' : ''}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onClick={() => !playerState.fileName && fileInputRef.current?.click()}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            style={{ display: 'none' }}
            onChange={e => handleFiles(e.target.files)}
          />

          {playerState.fileName ? (
            <div className="cassette-loaded">
              <div className="reels-container">
                <Reel spinning={playerState.isPlaying} />
                <div className="tape-bridge">
                  <div className="tape-line" />
                </div>
                <Reel spinning={playerState.isPlaying} />
              </div>
              <div className="track-name">{displayName}</div>
            </div>
          ) : (
            <div className="drop-zone">
              <div className="drop-icon">⏏</div>
              <div className="drop-text">
                ドラッグ＆ドロップ
                <br />
                <span>または クリックして選択</span>
              </div>
            </div>
          )}
        </div>

        {/* Progress */}
        <div className="transport-section">
          <div className="time-bar">
            <span className="time-label">{formatTime(playerState.currentTime)}</span>
            <div className="seek-wrapper">
              <div
                className="seek-fill"
                style={{ width: `${progress}%` }}
              />
              <input
                type="range"
                className="seek-slider"
                min={0}
                max={playerState.duration || 0}
                step={0.1}
                value={playerState.currentTime}
                onChange={handleSeek}
                disabled={!playerState.fileName}
              />
            </div>
            <span className="time-label">{formatTime(playerState.duration)}</span>
          </div>

          {/* Controls */}
          <div className="controls">
            <button
              className="ctrl-btn"
              onClick={() => seek(Math.max(0, playerState.currentTime - 10))}
              disabled={!playerState.fileName}
              title="10秒戻る"
            >
              ◀◀
            </button>
            <button
              className="ctrl-btn play-btn"
              onClick={togglePlay}
              disabled={!playerState.fileName}
              title={playerState.isPlaying ? '停止' : '再生'}
            >
              {playerState.isPlaying ? '■' : '▶'}
            </button>
            <button
              className="ctrl-btn"
              onClick={() => seek(Math.min(playerState.duration, playerState.currentTime + 10))}
              disabled={!playerState.fileName}
              title="10秒進む"
            >
              ▶▶
            </button>
          </div>

          {/* Volume */}
          <div className="volume-row">
            <span className="vol-label">VOL</span>
            <input
              type="range"
              className="vol-slider"
              min={0}
              max={1}
              step={0.01}
              value={playerState.volume}
              onChange={e => setVolume(parseFloat(e.target.value))}
            />
            <span className="vol-value">{Math.round(playerState.volume * 100)}</span>
          </div>
        </div>

        {/* Tape preset selector */}
        <div className="preset-section">
          <div className="preset-buttons">
            {Object.entries(TAPE_PRESETS).map(([key, p]) => (
              <button
                key={key}
                className={`preset-btn ${selectedPreset === key ? 'active' : ''}`}
                onClick={() => {
                  setSelectedPreset(key);
                  applyPreset(key);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <p className="preset-desc">{TAPE_PRESETS[selectedPreset]?.description}</p>
        </div>

        {/* Effects panel */}
        <div className="effects-panel">
          <div className="effects-title-row">
            <span className="effects-title">▸ TAPE EFFECTS</span>
            <button
              className={`effects-toggle ${effectsEnabled ? 'on' : 'off'}`}
              onClick={toggleEffects}
              title={effectsEnabled ? 'エフェクトをオフ' : 'エフェクトをオン'}
            >
              {effectsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
          <EffectSlider
            label="HIGH CUT"
            value={effects.highCutFreq}
            min={3000}
            max={20000}
            step={100}
            display={`${(effects.highCutFreq / 1000).toFixed(1)}kHz`}
            onChange={v => updateEffect('highCutFreq', v)}
          />
          <EffectSlider
            label="WOW/FLT"
            value={effects.wowFlutter}
            min={0}
            max={1}
            step={0.01}
            display={effects.wowFlutter.toFixed(2)}
            onChange={v => updateEffect('wowFlutter', v)}
          />
          <EffectSlider
            label="SATUR."
            value={effects.saturation}
            min={0}
            max={1}
            step={0.01}
            display={effects.saturation.toFixed(2)}
            onChange={v => updateEffect('saturation', v)}
          />
          <EffectSlider
            label="NOISE"
            value={effects.noiseLevel}
            min={0}
            max={1}
            step={0.01}
            display={effects.noiseLevel.toFixed(2)}
            onChange={v => updateEffect('noiseLevel', v)}
          />
          <EffectSlider
            label="WARMTH"
            value={effects.warmth}
            min={0}
            max={1}
            step={0.01}
            display={effects.warmth.toFixed(2)}
            onChange={v => updateEffect('warmth', v)}
          />
          <EffectSlider
            label="PITCH"
            value={effects.pitchRatio}
            min={0.95}
            max={1.05}
            step={0.001}
            display={effects.pitchRatio.toFixed(3)}
            onChange={v => updateEffect('pitchRatio', v)}
          />
        </div>

        {/* Load button */}
        {playerState.fileName && (
          <button
            className="load-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            ⏏ ファイルを変更
          </button>
        )}
      </div>
    </div>
  );
}
