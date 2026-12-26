const muteKey = 'clubMuted';

export function readClubMute(): boolean {
  try {
    return localStorage.getItem(muteKey) === 'true';
  } catch {
    return false;
  }
}

type Cue = 'deal' | 'chips' | 'fold' | 'check' | 'allin' | 'win' | 'turn' | 'reaction' | 'chat' | 'tomato' | 'snow';

export class ClubAudio {
  private context?: AudioContext;
  private noise?: AudioBuffer;

  constructor(private muted: boolean) {}

  unlock(preview = false) {
    if (this.muted || !window.AudioContext) return;
    try {
      const context = this.context ??= new AudioContext();
      if (context.state === 'running') {
        if (preview) this.play('check');
        return;
      }
      void context.resume().then(() => {
        if (preview && this.context === context) this.play('check');
      }).catch(() => {});
    } catch {
      this.close();
    }
  }

  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.close();
    else this.unlock(true);
    try {
      localStorage.setItem(muteKey, String(muted));
    } catch {
      return;
    }
  }

  close() {
    const context = this.context;
    this.context = undefined;
    this.noise = undefined;
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  }

  play(cue: Cue, delay = 0) {
    const context = this.context;
    if (this.muted || context?.state !== 'running') return;
    const now = context.currentTime + delay;
    const envelope = (at: number, duration: number, volume: number) => {
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.001, at);
      gain.gain.linearRampToValueAtTime(volume, at + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, at + duration);
      gain.connect(context.destination);
      return gain;
    };
    const tone = (pitch: number, endPitch: number, duration: number, volume: number, offset = 0) => {
      const at = now + offset;
      const oscillator = context.createOscillator();
      const gain = envelope(at, duration, volume);
      oscillator.type = 'triangle';
      oscillator.frequency.setValueAtTime(pitch, at);
      oscillator.frequency.exponentialRampToValueAtTime(endPitch, at + duration);
      oscillator.connect(gain);
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
      oscillator.start(at);
      oscillator.stop(at + duration);
    };
    const texture = (pitch: number, endPitch: number, duration: number, volume: number, offset = 0) => {
      if (!this.noise) {
        this.noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.2), context.sampleRate);
        const samples = this.noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      const at = now + offset;
      const source = context.createBufferSource();
      const filter = context.createBiquadFilter();
      const gain = envelope(at, duration, volume);
      source.buffer = this.noise;
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(pitch, at);
      filter.frequency.exponentialRampToValueAtTime(endPitch, at + duration);
      source.connect(filter).connect(gain);
      source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
      source.start(at);
      source.stop(at + duration);
    };

    try {
      switch (cue) {
        case 'deal':
          texture(2400, 1000, 0.09, 0.17);
          texture(2600, 1250, 0.09, 0.2, 0.075);
          break;
        case 'chips':
          tone(1700, 1150, 0.045, 0.035);
          tone(1350, 1050, 0.05, 0.03, 0.035);
          break;
        case 'fold':
          texture(1750, 440, 0.12, 0.16);
          break;
        case 'check':
          tone(280, 170, 0.06, 0.05);
          break;
        case 'allin':
          tone(250, 145, 0.15, 0.11);
          texture(3500, 1200, 0.12, 0.17, 0.02);
          break;
        case 'win':
          tone(720, 720, 0.16, 0.075);
          tone(1080, 1080, 0.22, 0.065, 0.1);
          break;
        case 'turn':
          tone(680, 680, 0.1, 0.055);
          tone(940, 940, 0.16, 0.07, 0.08);
          break;
        case 'reaction':
          tone(430, 880, 0.12, 0.065);
          break;
        case 'chat':
          tone(960, 810, 0.07, 0.035);
          break;
        case 'tomato':
          tone(210, 80, 0.13, 0.12);
          texture(1250, 280, 0.16, 0.21);
          break;
        case 'snow':
          texture(4100, 1300, 0.13, 0.2);
          tone(1050, 660, 0.065, 0.045);
          break;
      }
    } catch {
      this.close();
    }
  }
}
