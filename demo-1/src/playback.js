// Drive recorded poses from the media clock so dropped rendering frames cannot
// accumulate music/motion drift. Fall back to silent motion if autoplay fails.
export class DancePlayback {
  constructor(url, duration, onChange = () => {}) {
    this.duration = duration;
    this.time = 0;
    this.rate = 1;
    this.playing = true;
    this.soundEnabled = false;
    this.mediaClock = false;
    this.generation = 0;
    this.error = null;
    this.onChange = onChange;
    this.audio = new Audio(url);
    this.audio.id = 'dance-music';
    this.audio.preload = 'auto';
    this.audio.loop = true;
    this.audio.muted = true;
    this.audio.preservesPitch = true;
    this.audio.hidden = true;
    document.body.append(this.audio);
    this.audio.addEventListener('error', () => {
      this.error = 'Music could not load';
      this.mediaClock = false;
      this.soundEnabled = false;
      this.onChange();
    });
  }

  async start() {
    const generation = ++this.generation;
    try {
      this.audio.currentTime = this.time;
      await this.audio.play();
      if (generation !== this.generation || !this.playing) return;
      this.mediaClock = true;
      this.error = null;
    } catch (error) {
      if (generation !== this.generation) return;
      this.mediaClock = false;
      if (error.name !== 'NotAllowedError' && error.name !== 'AbortError') this.error = 'Music could not play';
      this.soundEnabled = false;
      this.audio.muted = true;
    }
    this.onChange();
  }

  setPlaying(value) {
    if (!value) this.audio.pause();
    this.update(0);
    this.playing = value;
    if (value) return this.start();
    ++this.generation;
    this.mediaClock = false;
    this.onChange();
  }

  setRate(value) {
    this.rate = value;
    this.audio.playbackRate = value;
  }

  setSource(url, duration) {
    ++this.generation;
    this.audio.pause();
    this.mediaClock = false;
    this.time = 0;
    this.duration = duration;
    this.error = null;
    this.audio.src = url;
    this.audio.load();
    this.audio.playbackRate = this.rate;
    this.audio.muted = !this.soundEnabled;
    this.onChange();
    if (this.playing) return this.start();
  }

  async setSoundEnabled(value) {
    this.soundEnabled = value;
    this.audio.muted = !value;
    // Called directly from the click handler to satisfy autoplay policies.
    if (this.playing && !this.mediaClock) await this.start();
    this.onChange();
  }

  seek(value) {
    this.time = Math.max(0, Math.min(value, this.duration - 0.001));
    this.audio.currentTime = this.time;
    return this.time;
  }

  update(delta) {
    if (this.playing) {
      this.time = this.mediaClock
        ? Math.min(this.audio.currentTime, this.duration - 0.000001)
        : (this.time + delta * this.rate) % this.duration;
    }
    return this.time;
  }

  getState() {
    return { time: this.time, playing: this.playing, rate: this.rate,
      soundEnabled: this.soundEnabled, clock: this.mediaClock ? 'audio' : 'silent',
      audioTime: this.audio.currentTime, audioDuration: this.audio.duration,
      audioUrl: this.audio.currentSrc || this.audio.src,
      audioPaused: this.audio.paused, muted: this.audio.muted,
      readyState: this.audio.readyState, error: this.error };
  }
}
