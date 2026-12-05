// Every sound is synthesised live with WebAudio, no audio files: the engine's rush, the scanner's
// rising tone and pings, the discovery chord, the jump's sweep, impacts, uploads, the low-fuel
// alarm, and a slow ambient drone with sparse bell notes.

const PENTATONIC = [0, 3, 5, 7, 10, 12, 15];

export function createSound() {
  let ctx = null;
  let master = null;
  let thrustGain = null;
  let thrustFilter = null;
  let scanOsc = null;
  let scanGain = null;
  let muted = false;
  let bellTimer = 4;
  let noiseBuffer = null;

  function makeNoise() {
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      data[i] = last;
    }
    return buffer;
  }

  function startDrone() {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = ctx.createGain();
    gain.gain.value = 0.05;
    filter.connect(gain);
    gain.connect(master);
    for (const [freq, detune] of [[55, -6], [82.4, 5], [110, 3]]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = detune;
      osc.connect(filter);
      osc.start();
    }
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();
  }

  /** Make the audio graph on the first key or click (browsers require a gesture). */
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);
    noiseBuffer = makeNoise();

    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    thrustFilter = ctx.createBiquadFilter();
    thrustFilter.type = 'lowpass';
    thrustFilter.frequency.value = 500;
    thrustGain = ctx.createGain();
    thrustGain.gain.value = 0;
    noise.connect(thrustFilter);
    thrustFilter.connect(thrustGain);
    thrustGain.connect(master);
    noise.start();

    scanOsc = ctx.createOscillator();
    scanOsc.type = 'sine';
    scanOsc.frequency.value = 300;
    scanGain = ctx.createGain();
    scanGain.gain.value = 0;
    scanOsc.connect(scanGain);
    scanGain.connect(master);
    scanOsc.start();
    startDrone();
  }

  function tone(freq, start, duration, type = 'sine', volume = 0.2, glideTo = null) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    osc.connect(gain);
    gain.connect(master);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  function noiseBurst(start, duration, freq, volume, sweepTo = null) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, start);
    if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, start + duration);
    filter.Q.value = 1.2;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(start);
    src.stop(start + duration + 0.05);
  }

  /** One-shot effects by name. */
  function play(name) {
    if (!ctx || muted) return;
    const t = ctx.currentTime;
    switch (name) {
      case 'ping':
        tone(1320, t, 0.12, 'sine', 0.08);
        break;
      case 'discovery':
        [0, 4, 7, 12, 16].forEach((semi, i) => tone(392 * Math.pow(2, semi / 12), t + i * 0.07, 1.4 - i * 0.1, 'triangle', 0.14));
        tone(98, t, 1.6, 'sine', 0.18);
        break;
      case 'jump':
        noiseBurst(t, 1.6, 200, 0.5, 4000);
        tone(80, t, 1.5, 'sawtooth', 0.08, 900);
        break;
      case 'land':
        noiseBurst(t, 1.5, 1600, 0.45, 140);
        tone(320, t, 1.3, 'sawtooth', 0.06, 70);
        tone(55, t + 1.2, 0.5, 'sine', 0.3, 40);
        break;
      case 'impact':
        noiseBurst(t, 0.35, 160, 0.7);
        tone(70, t, 0.3, 'sine', 0.3, 40);
        break;
      case 'upload':
        [0, 5, 7, 12, 17, 19].forEach((semi, i) => tone(523 * Math.pow(2, semi / 12), t + i * 0.06, 0.18, 'square', 0.05));
        break;
      case 'harvest':
        tone(220, t, 0.6, 'triangle', 0.15, 660);
        noiseBurst(t, 0.5, 2000, 0.15);
        break;
      case 'click':
        tone(880, t, 0.05, 'square', 0.04);
        break;
      case 'alarm':
        tone(660, t, 0.14, 'square', 0.06);
        tone(440, t + 0.16, 0.14, 'square', 0.06);
        break;
      case 'deny':
        tone(180, t, 0.18, 'sawtooth', 0.08);
        break;
      default:
        break;
    }
  }

  /** Continuous sounds, set every frame: engine level, scan tone, and the drone's bells. */
  function update(dt, { thrust, boost, skim, scanning, scanProgress }) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const engine = thrust ? (boost ? 0.32 : 0.2) : skim ? 0.25 : 0;
    thrustGain.gain.setTargetAtTime(engine, t, 0.06);
    thrustFilter.frequency.setTargetAtTime(boost ? 1400 : skim ? 2600 : 600, t, 0.1);
    scanGain.gain.setTargetAtTime(scanning ? 0.05 : 0, t, 0.05);
    scanOsc.frequency.setTargetAtTime(280 + scanProgress * 620, t, 0.05);
    bellTimer -= dt;
    if (bellTimer <= 0 && !muted) {
      bellTimer = 5 + Math.random() * 7;
      const semi = PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)];
      tone(220 * Math.pow(2, semi / 12), t, 3.5, 'sine', 0.035);
      tone(440 * Math.pow(2, semi / 12), t + 0.02, 2.5, 'sine', 0.015);
    }
  }

  function toggleMute() {
    muted = !muted;
    if (master) master.gain.value = muted ? 0 : 0.55;
    return muted;
  }

  return { unlock, play, update, toggleMute, get muted() { return muted; } };
}
