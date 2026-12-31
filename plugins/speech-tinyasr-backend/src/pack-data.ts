/**
 * The language packs of TinyASR, as data: the pinned files and the language
 * codes each model was read to have. Generated once from the pinned revision;
 * `packs.test.ts` checks it and the integration test reads the codes back from
 * the real program.
 */

/** https://huggingface.co/TelegramMessenger/TinyASR at this exact commit. */
export const TINYASR_MODEL_REVISION = "0b8ad96c026b90e3d47e20fa2b3d7b0c87a68239";

export interface TinyasrFile {
  /** Name in the repository's `models/` folder, without `.gz`. */
  fileName: string;
  /** Of the downloaded (gzip) file. */
  sha256: string;
  size: number;
  unpackedSize: number;
}

export interface TinyasrPackData extends TinyasrFile {
  id: string;
  /** The language codes the model takes, as it names them. */
  codes: readonly string[];
}

/** Tells speech from silence; every pack needs it. */
export const TINYASR_VAD: TinyasrFile = {
    fileName: "silero_vad.onnx",
    sha256: "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
    size: 1_936_861,
    unpackedSize: 2_204_103,
};

export const TINYASR_PACKS: readonly TinyasrPackData[] = [
  {
    id: "am",
    codes: ["am"],
    fileName: "am.tzf",
    sha256: "51a75b6df8bdc1b1d220015c5a9849499dfe63b8e1c59b7e9d4fa5777f6bb827",
    size: 36_730_123,
    unpackedSize: 41_182_851,
  },
  {
    id: "ar",
    codes: ["ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR"],
    fileName: "ar.tzf",
    sha256: "ab77dcb6a17fd2b4b0d0ecf1534f6b1147ab28dbabcd6e5a4c4340bdd5eeb4e3",
    size: 31_288_180,
    unpackedSize: 47_732_701,
  },
  {
    id: "be",
    codes: ["be"],
    fileName: "be.tzf",
    sha256: "550c75a2e67f7d9a8f9a294a30d174ea3d4e6823035ce7905581f034c406f744",
    size: 36_771_925,
    unpackedSize: 41_182_431,
  },
  {
    id: "bg-sr-hr-bs-sl-mk",
    codes: ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"],
    fileName: "bg-sr-hr-bs-sl-mk.tzf",
    sha256: "5a0818f88129b4ca15a6e5684901329a056661d9b8b8025d69ac8bb242d9d189",
    size: 36_792_910,
    unpackedSize: 41_178_617,
  },
  {
    id: "bn",
    codes: ["bn"],
    fileName: "bn.tzf",
    sha256: "acf676cdf33b97072f83224a5af7af105f1a4d86d7e448b6a4afc5d387cba791",
    size: 35_834_382,
    unpackedSize: 40_115_488,
  },
  {
    id: "el",
    codes: ["el"],
    fileName: "el.tzf",
    sha256: "d3f8672c1908d2bcc34c92ee33b32ea89deea0c0e94559b923d5b4a7f3cc2361",
    size: 35_845_004,
    unpackedSize: 40_113_843,
  },
  {
    id: "en-es-it-pt",
    codes: ["en", "es", "it", "pt"],
    fileName: "en-es-it-pt.tzf",
    sha256: "7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20",
    size: 32_201_841,
    unpackedSize: 36_923_569,
  },
  {
    id: "en-fa",
    codes: ["en", "fa"],
    fileName: "en-fa.tzf",
    sha256: "026ec5da9f9eede7619f2c18e1fe2766a389dd6368f998572d2edc7cb9e36411",
    size: 30_111_631,
    unpackedSize: 34_619_127,
  },
  {
    id: "en-km",
    codes: ["en", "km"],
    fileName: "en-km.tzf",
    sha256: "3c967ecf85208ef859f8610084df306b844f01a82f072aeda1413f960774d590",
    size: 30_127_841,
    unpackedSize: 34_618_350,
  },
  {
    id: "en-ru-uk",
    codes: ["en", "ru", "uk"],
    fileName: "en-ru-uk.tzf",
    sha256: "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
    size: 33_400_935,
    unpackedSize: 38_257_705,
  },
  {
    id: "fa",
    codes: ["fa"],
    fileName: "fa.tzf",
    sha256: "88dce8f9af55e337f325834222808017fe5764a35e5a8ac52375b4779808e71f",
    size: 35_815_690,
    unpackedSize: 40_114_515,
  },
  {
    id: "fr-de",
    codes: ["fr", "de"],
    fileName: "fr-de.tzf",
    sha256: "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226",
    size: 32_274_593,
    unpackedSize: 37_013_290,
  },
  {
    id: "gu-bn-pa-si-or-as",
    codes: ["gu", "bn", "pa", "si", "or", "as"],
    fileName: "gu-bn-pa-si-or-as.tzf",
    sha256: "5199fb8981ed019731d7baa1b078043607814b9c10ee76f0ef741a4583d9c83d",
    size: 38_290_793,
    unpackedSize: 42_788_832,
  },
  {
    id: "he",
    codes: ["he"],
    fileName: "he.tzf",
    sha256: "dcda824d137c690816796803af6dfccaab82beb3a1d9387e446803b12aa2d365",
    size: 37_799_563,
    unpackedSize: 42_249_722,
  },
  {
    id: "hi-mr-ur",
    codes: ["hi", "hi-Deva", "mr", "mr-Deva", "ur"],
    fileName: "hi-mr-ur.tzf",
    sha256: "e3e961db0dfb0fc7508b70015280a1e7aae97d5a458840ca08b7d475e59a94ed",
    size: 31_845_582,
    unpackedSize: 42_916_681,
  },
  {
    id: "hu-fi-et",
    codes: ["hu", "fi", "et"],
    fileName: "hu-fi-et.tzf",
    sha256: "1a9748a89206e1dd0d34111d36e9c26e6ce81118da9258287601adcaaebca353",
    size: 37_774_766,
    unpackedSize: 42_240_304,
  },
  {
    id: "id-ms",
    codes: ["id", "ms"],
    fileName: "id-ms.tzf",
    sha256: "5f4dc3a9a59b4ffbac3dfcef3cbd487c1859cb3967f38c1400e7a85230ae7eac",
    size: 31_307_736,
    unpackedSize: 37_020_915,
  },
  {
    id: "ja",
    codes: ["ja", "ja-Hira", "ja-Kana"],
    fileName: "ja.tzf",
    sha256: "a45ae9ceefd835f445129186d305162ee40a2c7603b2c8bd762e4a51cbb303d7",
    size: 38_764_152,
    unpackedSize: 43_302_166,
  },
  {
    id: "ka-hy",
    codes: ["ka", "hy"],
    fileName: "ka-hy.tzf",
    sha256: "28977ea8f4dae34968e1bc8f717dc8c34773fdbad97e5991c4fa369e22e5d73b",
    size: 36_813_389,
    unpackedSize: 41_183_471,
  },
  {
    id: "kk-ky",
    codes: ["kk", "ky"],
    fileName: "kk-ky.tzf",
    sha256: "9af0bc3bb49824d7c5e02a9f81118b19d5d8984af75479a8ab18e8e0ccc7bd12",
    size: 37_766_858,
    unpackedSize: 42_249_763,
  },
  {
    id: "ko",
    codes: ["ko"],
    fileName: "ko.tzf",
    sha256: "90628502ceb88b0d06f7d47a0d01f2a2c5be7ff5df940050c8a58837396a24f0",
    size: 37_771_646,
    unpackedSize: 42_241_406,
  },
  {
    id: "ku",
    codes: ["ku-Kurmanji", "ku-Sorani"],
    fileName: "ku.tzf",
    sha256: "142e1985f19571e75761fecd7d40d27d67f6c21090e4245cdebbb28205b08ae8",
    size: 36_787_158,
    unpackedSize: 41_178_347,
  },
  {
    id: "lt-lv",
    codes: ["lt", "lv"],
    fileName: "lt-lv.tzf",
    sha256: "908d833e27a77289c20ff114b9567e45836d33eb7b79af037df649906b7d6991",
    size: 36_807_639,
    unpackedSize: 41_175_992,
  },
  {
    id: "mn",
    codes: ["mn"],
    fileName: "mn.tzf",
    sha256: "4ad0c074a4996f2e7de27a96504b5967fb53dc218b1c701c7c7b34d87f50f295",
    size: 36_715_471,
    unpackedSize: 41_184_009,
  },
  {
    id: "my",
    codes: ["my"],
    fileName: "my.tzf",
    sha256: "d0deec7b8c745e5f66424c3b98e745d300b0c5f881372a040216dfcbdffda7ce",
    size: 35_838_550,
    unpackedSize: 40_117_529,
  },
  {
    id: "nl-sv-no-da-is-af",
    codes: ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"],
    fileName: "nl-sv-no-da-is-af.tzf",
    sha256: "f3953e13b986071c11fc333ae6d9ca973fc0a67e9364fb5203e4ac7082e8d234",
    size: 38_278_216,
    unpackedSize: 42_774_575,
  },
  {
    id: "pl-cs-sk",
    codes: ["pl", "cs", "sk"],
    fileName: "pl-cs-sk.tzf",
    sha256: "66ecf9a7b787e9dc77e8b1eb56357e38f309101ea8c531825b34961f8da891fd",
    size: 31_813_763,
    unpackedSize: 39_697_123,
  },
  {
    id: "ro-sq",
    codes: ["ro", "sq"],
    fileName: "ro-sq.tzf",
    sha256: "3ded1e7a2330cf38ebabbf1521d90f91ab6f3c32fbf01be009910fc190546d91",
    size: 36_809_390,
    unpackedSize: 41_175_750,
  },
  {
    id: "ta-te-kn-ml",
    codes: ["ta", "te", "kn", "ml"],
    fileName: "ta-te-kn-ml.tzf",
    sha256: "650a602c38c3472f0edc7aed79419fa059dc1b8887dc2e49e2333503add04853",
    size: 38_749_394,
    unpackedSize: 43_324_246,
  },
  {
    id: "tg",
    codes: ["tg"],
    fileName: "tg.tzf",
    sha256: "362f72d70df36b7c7dfeb78b440165d2c3035468dcb39eed0997aa371ebe2f69",
    size: 36_742_394,
    unpackedSize: 41_182_427,
  },
  {
    id: "th-lo",
    codes: ["th", "lo"],
    fileName: "th-lo.tzf",
    sha256: "0293cfe94a3a344c308365e348570427d6436f7bcc737da961d69eedc4c2b7d8",
    size: 36_804_870,
    unpackedSize: 41_183_271,
  },
  {
    id: "tk",
    codes: ["tk"],
    fileName: "tk.tzf",
    sha256: "17c8a03f92f6a80f3d20536fea81b685b8fe801f7b2226c767cf0f27fb27c967",
    size: 36_778_359,
    unpackedSize: 41_178_490,
  },
  {
    id: "tr-az",
    codes: ["tr", "az"],
    fileName: "tr-az.tzf",
    sha256: "8c24de3262e4615cb0734a32be7ebf9e48eaddf60d9a9bfd4f95d16bb0691a78",
    size: 31_313_496,
    unpackedSize: 37_020_527,
  },
  {
    id: "tt-ba",
    codes: ["tt", "ba"],
    fileName: "tt-ba.tzf",
    sha256: "3417ec872ce7cd9fff0935534a01d788d05b66d5c3e1b6c84f2b46d020442052",
    size: 37_754_681,
    unpackedSize: 42_248_672,
  },
  {
    id: "uz",
    codes: ["en", "uz-Latn", "uz-Latin-Russian", "uz-Cyrl"],
    fileName: "uz.tzf",
    sha256: "28593eb4d94907077162a508c3953913e25ee1ae7e1c49888812e86e4a955546",
    size: 34_192_838,
    unpackedSize: 39_151_265,
  },
  {
    id: "vi",
    codes: ["vi"],
    fileName: "vi.tzf",
    sha256: "57435cb0ccc03aabd571b15fe550dcb5474f7abc75d4e7f541aaa7d5cf6d25fe",
    size: 36_794_068,
    unpackedSize: 41_179_177,
  },
  {
    id: "yue",
    codes: ["yue"],
    fileName: "yue.tzf",
    sha256: "8e7cce5aed5c546930259bb7f0eb5073b72194c2a403775b5b30e00c32fec29e",
    size: 39_728_127,
    unpackedSize: 44_359_429,
  },
  {
    id: "zh",
    codes: ["zh-Hans", "zh-Hant"],
    fileName: "zh.tzf",
    sha256: "533cd1ccf30fc6f4e0308dfa81f80f0323bacc51a927c1850a24e7a8e176bb59",
    size: 37_248_428,
    unpackedSize: 49_852_403,
  },
];
