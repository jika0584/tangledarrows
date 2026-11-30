/**
 * Builds the game's sound effects as small WAV files in assets/sounds.
 * Everything is synthesised here, so there are no third-party audio files to
 * license. Run with: npm run gen:sounds
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 44_100;
const OUT_DIR = join(__dirname, '..', 'assets', 'sounds');

type Voice = (t: number) => number;

function render(seconds: number, voice: Voice): Float32Array {
  const samples = new Float32Array(Math.round(seconds * RATE));
  for (let i = 0; i < samples.length; i++) samples[i] = voice(i / RATE);
  return samples;
}

/** Short linear attack, exponential decay: no clicks at either end. */
function envelope(t: number, attack: number, decay: number, length: number): number {
  if (t < 0 || t > length) return 0;
  const rise = Math.min(1, t / attack);
  const fadeOut = Math.min(1, (length - t) / 0.01);
  return rise * Math.exp(-t / decay) * fadeOut;
}

/** A soft bell: fundamental plus a quiet octave and twelfth. */
function bell(freq: number, t: number): number {
  const w = 2 * Math.PI * freq * t;
  return Math.sin(w) + 0.3 * Math.sin(2 * w) + 0.12 * Math.sin(3 * w);
}

function writeWav(name: string, samples: Float32Array, gain: number): void {
  const peak = samples.reduce((max, s) => Math.max(max, Math.abs(s)), 0) || 1;
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, (samples[i] / peak) * gain));
    data.writeInt16LE(Math.round(v * 32_767), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(RATE, 24);
  header.writeUInt32LE(RATE * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(join(OUT_DIR, name), Buffer.concat([header, data]));
  console.log(`  ${name}  ${(samples.length / RATE).toFixed(2)} s`);
}

mkdirSync(OUT_DIR, { recursive: true });

// Escape: a quick plucked note that slides up a little. Each step of a combo
// plays the next note of a pentatonic scale (C5 D5 E5 G5 A5 C6).
const ESCAPE_NOTES = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5];
ESCAPE_NOTES.forEach((freq, index) => {
  const length = 0.16;
  const samples = render(length, (t) => {
    const glide = freq * (1 + 0.06 * Math.min(1, t / 0.05));
    return bell(glide, t) * envelope(t, 0.004, 0.05, length);
  });
  writeWav(`escape${index + 1}.wav`, samples, 0.5);
});

// Blocked: a soft low knock that drops in pitch.
{
  const length = 0.18;
  const samples = render(length, (t) => {
    const freq = 170 - 80 * Math.min(1, t / 0.12);
    const body = Math.sin(2 * Math.PI * freq * t);
    const knock = Math.sin(2 * Math.PI * 2 * freq * t) * Math.exp(-t / 0.01) * 0.4;
    return (body + knock) * envelope(t, 0.002, 0.05, length);
  });
  writeWav('blocked.wav', samples, 0.6);
}

// Hint: two gentle rising notes.
{
  const length = 0.36;
  const samples = render(length, (t) => {
    const first = bell(880, t) * envelope(t, 0.005, 0.08, 0.2);
    const second = bell(1318.5, t - 0.11) * envelope(t - 0.11, 0.005, 0.1, 0.25);
    return first + second;
  });
  writeWav('hint.wav', samples, 0.4);
}

// Win: an arpeggio up a major chord, ending on a held high note.
{
  const notes = [523.25, 659.25, 783.99, 1046.5];
  const step = 0.11;
  const length = step * (notes.length - 1) + 1.0;
  const samples = render(length, (t) =>
    notes.reduce((sum, freq, i) => {
      const start = i * step;
      const last = i === notes.length - 1;
      return sum + bell(freq, t - start) * envelope(t - start, 0.005, last ? 0.35 : 0.12, length - start);
    }, 0),
  );
  writeWav('win.wav', samples, 0.55);
}
