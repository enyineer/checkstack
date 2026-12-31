import {
  bytesToPcm16,
  pcm16ToBytes,
  resamplePcm16,
} from "@checkstack/voice-backend-api";

const WHISPER_RATE = 16_000;

/** A 16 kHz mono 16-bit WAV file of 8 kHz telephony PCM (what speech-to-text servers expect). */
export function wavForWhisper({ pcm8k }: { pcm8k: Uint8Array }): Uint8Array {
  const upsampled = resamplePcm16({
    pcm: { samples: bytesToPcm16({ bytes: pcm8k }), sampleRate: 8000 },
    targetRate: WHISPER_RATE,
  });
  const data = pcm16ToBytes({ samples: upsampled.samples });
  const out = new Uint8Array(44 + data.length);
  const view = new DataView(out.buffer);
  const tag = (offset: number, text: string) => {
    for (const [index, char] of [...text].entries())
      out[offset + index] = char.codePointAt(0) ?? 0;
  };
  tag(0, "RIFF");
  view.setUint32(4, 36 + data.length, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, WHISPER_RATE, true);
  view.setUint32(28, WHISPER_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, data.length, true);
  out.set(data, 44);
  return out;
}
