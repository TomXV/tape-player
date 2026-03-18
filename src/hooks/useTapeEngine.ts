import { useRef, useState, useCallback, useEffect } from 'react';

export interface TapeEffectParams {
  highCutFreq: number;
  wowFlutter: number;
  saturation: number;
  noiseLevel: number;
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
    curve[i] = k === 0 ? x : ((Math.PI + k) * x) / (Math.PI + k * Math.abs(x));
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
  const rafRef = useRef<number>(0);

  const [playerState, setPlayerState] = useState<PlayerState>({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    volume: 0.8,
    fileName: null,
  });

  const [effects, setEffects] = useState<TapeEffectParams>({
    highCutFreq: 12000,
    wowFlutter: 0.3,
    saturation: 0.4,
    noiseLevel: 0.05,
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

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = 4000;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = effectsRef.current.noiseLevel * 0.08;
    noiseGainRef.current = noiseGain;

    const noiseBuffer = createWhiteNoiseBuffer(ctx);
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    noiseSource.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noiseSource.start();

    delay.connect(waveShaper);
    waveShaper.connect(highCut);
    highCut.connect(masterGain);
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
    source.connect(delayRef.current!);
    source.start(0, offset);
    sourceRef.current = source;
    startTimeRef.current = ctx.currentTime;

    source.onended = () => {
      if (sourceRef.current === source) {
        sourceRef.current = null;
        offsetRef.current = 0;
        setPlayerState(s => ({ ...s, isPlaying: false, currentTime: 0 }));
      }
    };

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

  const updateEffect = useCallback(<K extends keyof TapeEffectParams>(
    key: K,
    value: TapeEffectParams[K]
  ) => {
    setEffects(prev => {
      const next = { ...prev, [key]: value };
      if (key === 'highCutFreq' && highCutRef.current)
        highCutRef.current.frequency.value = value as number;
      if (key === 'wowFlutter' && lfoGainRef.current)
        lfoGainRef.current.gain.value = (value as number) * 0.004;
      if (key === 'saturation' && waveShaperRef.current)
        waveShaperRef.current.curve = makeSaturationCurve(value as number);
      if (key === 'noiseLevel' && noiseGainRef.current)
        noiseGainRef.current.gain.value = (value as number) * 0.08;
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      ctxRef.current?.close();
    };
  }, []);

  return { playerState, effects, loadFile, togglePlay, seek, setVolume, updateEffect };
}
