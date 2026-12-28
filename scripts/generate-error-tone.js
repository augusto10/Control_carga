// Gera um alerta curto e forte, com frequencias audiveis em coletores moveis.
const fs = require('fs');
const path = require('path');

const rate = 44100;
const duration = 0.68;
const samples = Math.round(rate * duration);
const wav = Buffer.alloc(44 + samples * 2);
wav.write('RIFF', 0);
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples * 2, 40);

for (let i = 0; i < samples; i += 1) {
  const t = i / rate;
  const attack = Math.min(1, t / 0.008);
  const release = Math.min(1, (duration - t) / 0.06);
  const envelope = attack * release;
  const fundamental = 285;
  const tone = Math.sin(2 * Math.PI * fundamental * t)
    + 0.65 * Math.sin(2 * Math.PI * fundamental * 2 * t)
    + 0.3 * Math.sin(2 * Math.PI * fundamental * 3 * t);
  const sample = Math.tanh(tone * 1.65) * 0.92 * envelope;
  wav.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
}

fs.writeFileSync(path.join(__dirname, '../public/sounds/error-tone.wav'), wav);
