import { useRef, useState, useCallback, useEffect } from 'react';

export interface TapeEffectParams {
  highCutFreq: number;
  wowFlutter: number;
  saturation: number;
  noiseLevel: number;
  pitchRatio: number;  // テープモーター速度（1.0=等倍、0.985=気持ち低め）
  warmth: number;      // 低中域の厚み（0〜1）
}

export interface PlayerState {
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  fileName: string | null;
}

function makeSaturationCurve(amount: number): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const k = amount * 50;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    if (k === 0) {
      curve[i] = x;
    } else if (x >= 0) {
      // 正側: 通常のソフトクリッピング
      curve[i] = ((Math.PI + k) * x) / (Math.PI + k * Math.abs(x));
    } else {
      // 負側: 少し硬めのクリッピング（非対称 → 偶数次倍音 = テープの磁気飽和感）
      const k2 = k * 1.35;
      curve[i] = (((Math.PI + k2) * x) / (Math.PI + k2 * Math.abs(x))) * 0.94;
    }
  }
  return curve;
}

function createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const bufferSize = ctx.sampleRate * 2;
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

export const TAPE_PRESETS: Record<string, { label: string; description: string } & TapeEffectParams> = {
  'type1-worn': {
    label: 'Type I  劣化品',
    description: '長年使い込まれたノーマルテープ。ヒスノイズが目立ち、ワウ・フラッターも強め。帯域が狭く、こもった独特の温かみがある。',
    highCutFreq: 8500, wowFlutter: 0.40, saturation: 0.18,
    noiseLevel: 0.30, pitchRatio: 0.980, warmth: 0.7,
  },
  'type1': {
    label: 'Type I  標準',
    description: '一般的なノーマルテープ（フェリクロム）。~10kHz前後で高音が落ち、適度なヒスノイズと揺れがある。ラジカセやウォークマン世代の定番音質。',
    highCutFreq: 10500, wowFlutter: 0.10, saturation: 0.05,
    noiseLevel: 0.15, pitchRatio: 0.985, warmth: 0.5,
  },
  'type2': {
    label: 'Type II  Chrome',
    description: '高バイアスのクロームテープ（CrO₂）。~15kHzまで再生でき、ノイズも少ない。ハイポジとも呼ばれ、音楽録音の定番だった上位モデル。',
    highCutFreq: 15000, wowFlutter: 0.06, saturation: 0.03,
    noiseLevel: 0.08, pitchRatio: 0.992, warmth: 0.3,
  },
  'type4': {
    label: 'Type IV  Metal',
    description: 'カセットテープの最高峰、メタルテープ。~18kHzまで収録可能で、ダイナミックレンジも広い。S/N比が高くクリアだが、対応デッキが必要だった。',
    highCutFreq: 18000, wowFlutter: 0.03, saturation: 0.02,
    noiseLevel: 0.04, pitchRatio: 0.996, warmth: 0.2,
  },
};

export function useTapeEngine() {
  const ctxRef = useRef<AudioContext | null>(null);
  const audioBufferRef = useRef<AudioBuffer | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const startTimeRef = useRef<number>(0);
  const offsetRef = useRef<number>(0);

  const masterGainRef = useRef<GainNode | null>(null);
  const highCutRef = useRef<BiquadFilterNode | null>(null);
  const waveShaperRef = useRef<WaveShaperNode | null>(null);
  const delayRef = useRef<DelayNode | null>(null);
  const lfoRef = useRef<OscillatorNode | null>(null);
  const lfoGainRef = useRef<GainNode | null>(null);
  const noiseGainRef = useRef<GainNode | null>(null);
  const warmthFilterRef = useRef<BiquadFilterNode | null>(null);
  const flutterLFORef = useRef<OscillatorNode | null>(null);
  const flutterGainRef = useRef<GainNode | null>(null);
  const azimuthDelayRef = useRef<DelayNode | null>(null);
  const rafRef = useRef<number>(0);

  const [playerState, setPlayerState] = useState<PlayerState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.8,
    fileName: null,
  });

  const [effectsEnabled, setEffectsEnabled] = useState(true);
  const effectsEnabledRef = useRef(true);

  const [effects, setEffects] = useState<TapeEffectParams>({
    highCutFreq: 10500,  // ノーマルテープ相当（Type I フェリクロム）
    wowFlutter: 0.10,
    saturation: 0.05,
    noiseLevel: 0.15,
    pitchRatio: 0.985,
    warmth: 0.5,
  });

  const effectsRef = useRef(effects);
  effectsRef.current = effects;

  const playerStateRef = useRef(playerState);
  playerStateRef.current = playerState;

  const initAudioContext = useCallback(() => {
    if (ctxRef.current) return ctxRef.current;

    const ctx = new AudioContext();
    ctxRef.current = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = playerStateRef.current.volume;
    masterGainRef.current = masterGain;

    const highCut = ctx.createBiquadFilter();
    highCut.type = 'lowpass';
    highCut.frequency.value = effectsRef.current.highCutFreq;
    highCut.Q.value = 0.5;
    highCutRef.current = highCut;

    const waveShaper = ctx.createWaveShaper();
    waveShaper.curve = makeSaturationCurve(effectsRef.current.saturation);
    waveShaper.oversample = '4x';
    waveShaperRef.current = waveShaper;

    const delay = ctx.createDelay(0.05);
    delay.delayTime.value = 0.005;
    delayRef.current = delay;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.8;
    lfoRef.current = lfo;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = effectsRef.current.wowFlutter * 0.004;
    lfoGainRef.current = lfoGain;

    lfo.connect(lfoGain);
    lfoGain.connect(delay.delayTime);
    lfo.start();

    // Flutter LFO（高周波の揺れ、三角波でランダム感）
    const flutterLFO = ctx.createOscillator();
    flutterLFO.type = 'triangle';
    flutterLFO.frequency.value = 11.3;
    flutterLFORef.current = flutterLFO;

    const flutterGain = ctx.createGain();
    flutterGain.gain.value = effectsRef.current.wowFlutter * 0.0008;
    flutterGainRef.current = flutterGain;

    flutterLFO.connect(flutterGain);
    flutterGain.connect(delay.delayTime);
    flutterLFO.start();

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 4000;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = effectsRef.current.noiseLevel * 0.08;
    noiseGainRef.current = noiseGain;

    // ノイズLFO（低速でゲインを揺らす → 一定じゃない自然なヒスノイズ）
    const noiseLFO = ctx.createOscillator();
    noiseLFO.type = 'sine';
    noiseLFO.frequency.value = 0.13;
    const noiseLFOGain = ctx.createGain();
    noiseLFOGain.gain.value = effectsRef.current.noiseLevel * 0.015;
    noiseLFO.connect(noiseLFOGain);
    noiseLFOGain.connect(noiseGain.gain);
    noiseLFO.start();

    const noiseBuffer = createWhiteNoiseBuffer(ctx);
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noiseSource.start();

    // ウォームネスフィルター（低中域 300Hz をブースト）
    const warmthFilter = ctx.createBiquadFilter();
    warmthFilter.type = 'peaking';
    warmthFilter.frequency.value = 300;
    warmthFilter.Q.value = 0.8;
    warmthFilter.gain.value = effectsRef.current.warmth * 8; // 0〜8dB
    warmthFilterRef.current = warmthFilter;

    // アジマスずれ: LR位相差（テープヘッドのズレ再現）
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);
    const azimuthDelay = ctx.createDelay(0.01);
    azimuthDelay.delayTime.value = 0.0002; // 0.2ms Rチャンネル遅延
    azimuthDelayRef.current = azimuthDelay;

    delay.connect(waveShaper);
    waveShaper.connect(warmthFilter);
    warmthFilter.connect(highCut);
    highCut.connect(splitter);
    splitter.connect(merger, 0, 0);        // L → そのまま
    splitter.connect(azimuthDelay, 1);     // R → ディレイ
    azimuthDelay.connect(merger, 0, 1);    // 遅延R → マージ右
    merger.connect(masterGain);
    masterGain.connect(ctx.destination);

    return ctx;
  }, []);

  const updateCurrentTime = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx || !playerStateRef.current.isPlaying) return;

    const elapsed = ctx.currentTime - startTimeRef.current;
    const currentTime = Math.min(offsetRef.current + elapsed, playerStateRef.current.duration);

    setPlayerState(s => ({ ...s, currentTime }));

    if (currentTime >= playerStateRef.current.duration) {
      offsetRef.current = 0;
      setPlayerState(s => ({ ...s, isPlaying: false, currentTime: 0 }));
      return;
    }

    rafRef.current = requestAnimationFrame(updateCurrentTime);
  }, []);

  const play = useCallback((startOffset?: number) => {
    const ctx = initAudioContext();
    const audioBuffer = audioBufferRef.current;
    if (!audioBuffer) return;

    if (ctx.state === 'suspended') ctx.resume();

    if (sourceRef.current) {
      try { sourceRef.current.stop(); } catch { /* ignore */ }
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }

    const offset = startOffset ?? offsetRef.current;
    offsetRef.current = offset;

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = effectsEnabledRef.current ? effectsRef.current.pitchRatio : 1.0;
    source.connect(delayRef.current!);
    source.start(0, offset);
    sourceRef.current = source;
    startTimeRef.current = ctx.currentTime;

    source.onended = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
        offsetRef.current = 0;
        // 停止時ノイズをオフ
        if (noiseGainRef.current) noiseGainRef.current.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
        setPlayerState(s => ({ ...s, isPlaying: false, currentTime: 0 }));
      }
    };

    // 再生時ノイズをオン
    if (noiseGainRef.current && effectsEnabledRef.current) {
      noiseGainRef.current.gain.setTargetAtTime(effectsRef.current.noiseLevel * 0.08, ctx.currentTime, 0.2);
    }

    setPlayerState(s => ({ ...s, isPlaying: true }));
    rafRef.current = requestAnimationFrame(updateCurrentTime);
  }, [initAudioContext, updateCurrentTime]);

  const pause = useCallback(() => {
    const ctx = ctxRef.current;
    if (!ctx || !sourceRef.current) return;

    const elapsed = ctx.currentTime - startTimeRef.current;
    offsetRef.current = offsetRef.current + elapsed;

    try { sourceRef.current.stop(); } catch { /* ignore */ }
    sourceRef.current.disconnect();
    sourceRef.current = null;

    // 停止時ノイズをオフ
    if (noiseGainRef.current) noiseGainRef.current.gain.setTargetAtTime(0, ctx.currentTime, 0.1);

    cancelAnimationFrame(rafRef.current);
    setPlayerState(s => ({ ...s, isPlaying: false }));
  }, []);

  const togglePlay = useCallback(() => {
    if (playerStateRef.current.isPlaying) {
      pause();
    } else {
      play();
    }
  }, [play, pause]);

  const seek = useCallback((time: number) => {
    const wasPlaying = playerStateRef.current.isPlaying;
    if (wasPlaying) {
      const ctx = ctxRef.current;
      if (ctx && sourceRef.current) {
        try { sourceRef.current.stop(); } catch { /* ignore */ }
        sourceRef.current.disconnect();
        sourceRef.current = null;
      }
      cancelAnimationFrame(rafRef.current);
    }
    offsetRef.current = time;
    setPlayerState(s => ({ ...s, currentTime: time, isPlaying: false }));
    if (wasPlaying) play(time);
  }, [play]);

  const setVolume = useCallback((vol: number) => {
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = vol;
    }
    setPlayerState(s => ({ ...s, volume: vol }));
  }, []);

  const loadFile = useCallback(async (file: File) => {
    const ctx = initAudioContext();

    if (sourceRef.current) {
      try { sourceRef.current.stop(); } catch { /* ignore */ }
      sourceRef.current.disconnect();
      sourceRef.current = null;
    }
    cancelAnimationFrame(rafRef.current);
    offsetRef.current = 0;

    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    audioBufferRef.current = audioBuffer;

    setPlayerState(s => ({
      ...s,
      isPlaying: false,
      currentTime: 0,
      duration: audioBuffer.duration,
      fileName: file.name,
    }));
  }, [initAudioContext]);

  const applyPreset = useCallback((presetKey: string) => {
    const preset = TAPE_PRESETS[presetKey];
    if (!preset) return;
    const { label: _, ...params } = preset;
    setEffects(params);
    if (!effectsEnabledRef.current) return;
    if (highCutRef.current) highCutRef.current.frequency.value = params.highCutFreq;
    if (lfoGainRef.current) lfoGainRef.current.gain.value = params.wowFlutter * 0.004;
    if (flutterGainRef.current) flutterGainRef.current.gain.value = params.wowFlutter * 0.0008;
    if (waveShaperRef.current) waveShaperRef.current.curve = makeSaturationCurve(params.saturation);
    if (warmthFilterRef.current) warmthFilterRef.current.gain.value = params.warmth * 8;
    if (noiseGainRef.current && playerStateRef.current.isPlaying)
      noiseGainRef.current.gain.setTargetAtTime(params.noiseLevel * 0.08, ctxRef.current!.currentTime, 0.1);
    if (sourceRef.current) sourceRef.current.playbackRate.value = params.pitchRatio;
  }, []);

  const toggleEffects = useCallback(() => {
    const next = !effectsEnabledRef.current;
    effectsEnabledRef.current = next;
    setEffectsEnabled(next);

    const isPlaying = playerStateRef.current.isPlaying;

    if (next) {
      // エフェクトON: 実際の値を復元
      if (highCutRef.current) highCutRef.current.frequency.value = effectsRef.current.highCutFreq;
      if (lfoGainRef.current) lfoGainRef.current.gain.value = effectsRef.current.wowFlutter * 0.004;
      if (flutterGainRef.current) flutterGainRef.current.gain.value = effectsRef.current.wowFlutter * 0.0008;
      if (waveShaperRef.current) waveShaperRef.current.curve = makeSaturationCurve(effectsRef.current.saturation);
      if (warmthFilterRef.current) warmthFilterRef.current.gain.value = effectsRef.current.warmth * 8;
      if (sourceRef.current) sourceRef.current.playbackRate.value = effectsRef.current.pitchRatio;
      if (azimuthDelayRef.current) azimuthDelayRef.current.delayTime.value = 0.0002;
      if (noiseGainRef.current && isPlaying) {
        const ctx = ctxRef.current!;
        noiseGainRef.current.gain.setTargetAtTime(effectsRef.current.noiseLevel * 0.08, ctx.currentTime, 0.1);
      }
    } else {
      // エフェクトOFF: バイパス状態（素の音）
      if (highCutRef.current) highCutRef.current.frequency.value = 20000;
      if (lfoGainRef.current) lfoGainRef.current.gain.value = 0;
      if (flutterGainRef.current) flutterGainRef.current.gain.value = 0;
      if (waveShaperRef.current) waveShaperRef.current.curve = makeSaturationCurve(0);
      if (warmthFilterRef.current) warmthFilterRef.current.gain.value = 0;
      if (sourceRef.current) sourceRef.current.playbackRate.value = 1.0;
      if (azimuthDelayRef.current) azimuthDelayRef.current.delayTime.value = 0;
      if (noiseGainRef.current) {
        const ctx = ctxRef.current!;
        noiseGainRef.current.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
      }
    }
  }, []);

  const updateEffect = useCallback(<K extends keyof TapeEffectParams>(
    key: K,
    value: TapeEffectParams[K]
  ) => {
    setEffects(prev => {
      const next = { ...prev, [key]: value };
      if (key === 'highCutFreq' && highCutRef.current)
        highCutRef.current.frequency.value = value as number;
      if (key === 'wowFlutter' && lfoGainRef.current) {
        lfoGainRef.current.gain.value = (value as number) * 0.004;
        if (flutterGainRef.current)
          flutterGainRef.current.gain.value = (value as number) * 0.0008;
      }
      if (key === 'saturation' && waveShaperRef.current)
        waveShaperRef.current.curve = makeSaturationCurve(value as number);
      if (key === 'noiseLevel' && noiseGainRef.current)
        noiseGainRef.current.gain.value = (value as number) * 0.08;
      if (key === 'warmth' && warmthFilterRef.current)
        warmthFilterRef.current.gain.value = (value as number) * 8;
      if (key === 'pitchRatio' && sourceRef.current)
        sourceRef.current.playbackRate.value = value as number;
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      ctxRef.current?.close();
    };
  }, []);

  return { playerState, effects, effectsEnabled, loadFile, togglePlay, seek, setVolume, updateEffect, toggleEffects, applyPreset };
}
