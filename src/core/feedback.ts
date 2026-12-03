import type { Settings } from './model';
type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
/** One lazily-created context. No page-load or resume event ever starts audio. */
export class CompletionFeedback {
  private context: AudioContext | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private unlock(): AudioContext | null {
    try {
      const Audio = window.AudioContext || (window as AudioWindow).webkitAudioContext;
      if (!Audio) return null;
      if (!this.context || this.context.state === 'closed') this.context = new Audio({ latencyHint: 'interactive' });
      return this.context;
    } catch { return null; }
  }
  complete(settings: Settings): void {
    if (settings.hapticsEnabled && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(12); } catch { /* Genuine capability only; visual feedback always remains. */ }
    }
    if (!settings.soundEnabled) return;
    const context = this.unlock(); if (!context) return;
    const play = () => { if (context.state === 'running' && document.visibilityState === 'visible') this.chime(context, false); };
    if (context.state === 'running') play(); else void context.resume().then(play).catch(() => {});
  }
  celebrate(soundEnabled: boolean): void {
    const context = this.context;
    if (soundEnabled && context?.state === 'running' && document.visibilityState === 'visible') this.chime(context, true);
  }
  private chime(context: AudioContext, finale: boolean) {
    const notes = finale ? [587.33, 739.99, 880, 1174.66] : [587.33, 880, 1174.66];
    const master = context.createGain(); master.gain.value = finale ? .23 : .19; master.connect(context.destination);
    let remaining = notes.length;
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator(), envelope = context.createGain();
      const start = context.currentTime + .004 + index * (finale ? .07 : .021), duration = finale ? .4 : .2;
      oscillator.type = 'sine'; oscillator.frequency.value = frequency;
      envelope.gain.setValueAtTime(.0001, start); envelope.gain.exponentialRampToValueAtTime(.32 / notes.length, start + .008); envelope.gain.exponentialRampToValueAtTime(.0001, start + duration);
      oscillator.connect(envelope); envelope.connect(master); oscillator.start(start); oscillator.stop(start + duration + .015);
      oscillator.onended = () => { oscillator.disconnect(); envelope.disconnect(); if (--remaining === 0) master.disconnect(); };
    });
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => { void context.suspend().catch(() => {}); }, 4500);
  }
  suspend(): void { if (this.context?.state === 'running') void this.context.suspend().catch(() => {}); }
  dispose(): void { if (this.idleTimer) clearTimeout(this.idleTimer); void this.context?.close().catch(() => {}); this.context = null; }
}
export const supportsHaptics = () => typeof navigator.vibrate === 'function';
