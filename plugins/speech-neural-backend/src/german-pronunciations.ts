/**
 * Words eSpeak NG's German voice reads wrong (it spells "Checkstack" with the
 * sound of "ich"). `ipa` is eSpeak NG's own notation, which Piper models are
 * trained on. Administrators add their own words in the speech library
 * settings; theirs win over these.
 */
import type { PronunciationOverride } from "@checkstack/voice-backend-api";

export const GERMAN_PRONUNCIATIONS: readonly PronunciationOverride[] = [
  { word: "Checkstack", kind: "ipa", value: "tʃˈɛkstˌɛk" },
  { word: "Jellyfin", kind: "ipa", value: "dʒˈɛlifˌɪn" },
  { word: "Kubernetes", kind: "ipa", value: "kˌuːbɜnˈeːtəs" },
  { word: "Redis", kind: "ipa", value: "ɾˈeːdɪs" },
  { word: "Postgres", kind: "ipa", value: "pˈoːstɡɾɛs" },
  { word: "PostgreSQL", kind: "ipa", value: "pˈoːstɡɾɛs kuː ˈɛl" },
  { word: "nginx", kind: "ipa", value: "ˈɛndʒɪn ˈɪks" },
];
