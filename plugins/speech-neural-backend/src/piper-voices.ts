/**
 * The German voices of the Piper family offered by the speech library. Adding a
 * voice is one row here: its two files (model and config) pinned by checksum.
 *
 * Only voices whose training data AND base model allow commercial use belong
 * here. Thorsten "medium" is CC0 data on a CC0 base model. Thorsten "high" is
 * NOT offered: it was fine-tuned from the Lessac voice, whose dataset forbids
 * commercial use.
 */
export const PIPER_ENTRY_ID = "speech-neural.piper";

const REVISION = "b35e8d70c72a6e090b48d2886a80bce91d8a9593";
export const PIPER_BASE = `https://huggingface.co/rhasspy/piper-voices/resolve/${REVISION}`;
export const PIPER_LICENSE_URL = `https://huggingface.co/rhasspy/piper-voices/blob/${REVISION}/de/de_DE/thorsten/medium/MODEL_CARD`;

export interface PiperVoice {
  /** PERSISTED (the chosen voice): never rename. */
  id: string;
  label: string;
  description: string;
  language: "de-DE";
  /** The files under `PIPER_BASE`, with their checksums and sizes. */
  model: { path: string; sha256: string; size: number };
  config: { path: string; sha256: string; size: number };
}

export const PIPER_VOICES: readonly PiperVoice[] = [
  {
    id: "thorsten",
    label: "Thorsten (male)",
    description: "German, a clear male voice.",
    language: "de-DE",
    model: {
      path: "de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx",
      sha256:
        "fd270eb3d1ebf91d763f8a0f949b1b1bebdfefaea18c3aaf8577dd34536e064f",
      size: 63_221_984,
    },
    config: {
      path: "de/de_DE/thorsten/medium/de_DE-thorsten-medium.onnx.json",
      sha256:
        "e5bb7410dcbbcc0be6f4544f6bc66612b315ab5cb3099ec44bb46d860bc7cca9",
      size: 6455,
    },
  },
];

export const piperModelArtifact = (voice: string) => `model-${voice}`;
export const piperConfigArtifact = (voice: string) => `config-${voice}`;
