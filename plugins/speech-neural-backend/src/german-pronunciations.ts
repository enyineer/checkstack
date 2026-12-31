/**
 * How the German voice says words eSpeak NG's German rules get wrong: product
 * names, IT words that keep their English sound, and abbreviations. The values
 * are in the phoneme notation of the speech models (diphthongs `I W Y`,
 * affricates `ʤ ʧ ʦ`, stress marks `ˈ ˌ`). Administrators add their own words
 * in the speech library settings; theirs win over these.
 *
 * Abbreviations appear spelled with spaces ("H T T P") as well: the platform
 * writes them that way before a German voice gets the text.
 */
import type { PronunciationOverride } from "@checkstack/voice-backend-api";

/** Written word -> phonemes. */
const WORDS: Readonly<Record<string, string>> = {
  Checkstack: "ʧˈɛkstɛk",
  Jellyfin: "ʤˈɛliːfɪn",
  "Home Assistant": "hˈoːm ɛsˈɪstənt",
  Grafana: "ɡɾafˈaːnaː",
  Kubernetes: "kˌuːbɜnˈeːtəs",
  Docker: "dˈɔkɜ",
  Postgres: "pˈoːstɡɾɛs",
  PostgreSQL: "pˈoːstɡɾɛs kˌuː ˈɛl",
  MySQL: "mˈI ˌɛskˌuːˈɛl",
  Redis: "ɾˈeːdɪs",
  nginx: "ˈɛnʤɪn ˈɪks",
  Server: "zˈœɾvɜ",
  Webserver: "vˈɛpsœɾvɜ",
  Service: "sˈœɾvɪs",
  Backend: "bˈækˌɛnd",
  Cluster: "klˈastɜ",
  Node: "nˈOdə",
  Backup: "bˈɛkap",
  Proxy: "pɾˈɔksiː",
  Gateway: "ɡˈAtwA",
  "Bad Gateway": "bˈɛt ɡˈAtwA",
  "Not Found": "nˈɔt fˈWnt",
  "Service Unavailable": "sˈœɾvɪs ˌanəvˈeːləbəl",
  "Internal Server Error": "ɪntˈœɾnəl sˈœɾvɜ ˈɛɾɔɾ",
  "Load Balancer": "lˈoːt bˈɛlɛnsɜ",
  Database: "dˈAtəbAs",
  Timeout: "tˈImWt",
  Dashboard: "dˈæʃbɔːd",
  Cloud: "klˈWt",
  Cloudflare: "klˈWtflɛːɐ",
  Proxmox: "pɾˈɔksmɔks",
  Nextcloud: "nˈɛkstklWt",
  Uptime: "ˈap tˈIm",
  Image: "ˈɪmɪʧ",
  Deployment: "dɪplˈɔɪmənt",
  Pipeline: "pˈIplIn",
  Healthcheck: "hˈɛlt ʧˈɛk",
  Incident: "ˈɪnsɪdənt",
  Firewall: "fˈIɜvoːl",
  Storage: "ʃtˈoːɾɪʧ",
  Request: "ɾɪkvˈɛst",
  Response: "ɾɪspˈɔns",
  GitHub: "ɡˈɪthap",
  GitLab: "ɡˈɪtlɛp",
  Windows: "vˈɪndoːs",
  Slack: "slˈɛk",
  Jenkins: "ʤˈɛŋkɪns",
  Vaultwarden: "vˈoːltvɔɾdən",
  Unifi: "jˈuːniːfI",
  TrueNAS: "tɾˈuː nˈas",
  OPNsense: "ˌoːpˌeːˌɛnzˈɛns",
  RAM: "ɾˈɛm",
  Status: "ʃtˈaːtʊːs",
  db: "deːbˈeː",
  SSH: "ˌɛsʔˌɛshˈaː",
  "S S H": "ˌɛsʔˌɛshˈaː",
  API: "ˌaːpˌeːˈiː",
  URL: "ˌuːˌɛɾˈɛl",
  IP: "ˌiːpˈeː",
  SLO: "ˌɛsˌɛlˈoː",
  "A P I": "ˌaːpˌeːˈiː",
  "U R L": "ˌuːˌɛɾˈɛl",
  "I P": "ˌiːpˈeː",
  "S L O": "ˌɛsˌɛlˈoː",
  "H T T P": "hˌaːteːteːpˈeː",
  "H T T P S": "hˌaːteːteːpˈeː ˈɛs",
};

export const GERMAN_PRONUNCIATIONS: readonly PronunciationOverride[] =
  Object.entries(WORDS).map(([word, value]) => ({
    word,
    kind: "ipa" as const,
    value,
  }));

/**
 * IPA as the list above or an administrator writes it, in the symbols the model
 * knows. Unlike the English conversion, "r" stays: it is not the English sound.
 */
export function germanIpaToPhonemes({ ipa }: { ipa: string }): string {
  return ipa
    .normalize("NFC")
    .replaceAll("\u0361", "")
    .replaceAll("aɪ", "I")
    .replaceAll("aʊ", "W")
    .replaceAll("ɔʏ", "Y")
    .replaceAll("dʒ", "ʤ")
    .replaceAll("tʃ", "ʧ")
    .replaceAll("ʏ", "yː")
    .replaceAll("g", "ɡ")
    .replaceAll(/[/[\]]/g, "");
}

/** A pronunciation is phonemized apart from the words around it: no space before the punctuation that follows. */
export function closeUpPunctuation({ phonemes }: { phonemes: string }): string {
  return phonemes.replaceAll(/ (?=[,.:;!?])/g, "");
}
