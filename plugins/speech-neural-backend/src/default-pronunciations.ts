/**
 * Pronunciations that ship with Checkstack: words the speech models get wrong.
 * `ipa` is in the phoneme notation of the speech models (the diphthongs `A I O W Y`,
 * affricates `ʤ ʧ`, stress marks `ˈ ˌ`). Administrators add their own words in the
 * speech library settings; theirs win over these.
 */
import type { PronunciationOverride } from "@checkstack/voice-backend-api";

export const DEFAULT_PRONUNCIATIONS: readonly PronunciationOverride[] = [
  { word: "Kubernetes", kind: "ipa", value: "kˌubɚnˈɛtiz" },
  { word: "Redis", kind: "ipa", value: "ɹˈɛdɪs" },
  { word: "PostgreSQL", kind: "ipa", value: "pˈOstɡɹˌɛs kjˌuˈɛl" },
  { word: "Postgres", kind: "ipa", value: "pˈOstɡɹˌɛs" },
  { word: "nginx", kind: "ipa", value: "ˈɛnʤənˌɛks" },
  { word: "Checkstack", kind: "ipa", value: "ʧˈɛkstˌæk" },
  { word: "SLO", kind: "ipa", value: "ˌɛsˌɛlˈO" },
  { word: "SLOs", kind: "ipa", value: "ˌɛsˌɛlˈOz" },
  { word: "API", kind: "ipa", value: "ˌApˌiˈI" },
  { word: "APIs", kind: "ipa", value: "ˌApˌiˈIz" },
  { word: "URL", kind: "ipa", value: "jˌuˌɑɹˈɛl" },
  { word: "DNS", kind: "ipa", value: "dˌiˌɛnˈɛs" },
  { word: "SSH", kind: "ipa", value: "ˌɛsˌɛsˈAʧ" },
  { word: "TLS", kind: "ipa", value: "tˌiˌɛlˈɛs" },
];
