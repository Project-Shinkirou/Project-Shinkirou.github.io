import type { Locale } from './i18n.ts';
import type { VndbTitle } from './site-data.ts';

// Reviewed VNDB Kana metadata, 2026-12-21. Look up each ID at https://vndb.org/<id>.
// v IDs use official titles with a released official edition in that language
// (release IDs in field order). v9887 zh-Hans comes from r160091 directly.
// r IDs use only that edition's own language titles, including demo/subtitle text.
// Never use an edition label as a generic fallback for another edition.
const names: Record<string, Partial<Record<Locale, string>>> = {
  v562: { en: "Sakura no Uta -To Dance Over the Cherry Blossoms-", 'zh-cn': "樱之诗 −于樱之森上飞舞−" }, // r160476
  v751: { en: "Rewrite" }, // r46419
  v1286: { en: "Eden* They Were Only Two, On The Planet", 'zh-cn': "eden* They were only two, on the planet." }, // r35705, r96958
  v3144: { en: "Wonderful Everyday ~Diskontinuierliches Dasein~" }, // r21416
  v9887: { en: "STEINS;GATE Octet of Shifting Space", 'zh-cn': "STEINS;GATE 変移空间的八比特" }, // r160091
  v10557: { en: "HimaNatsu: Of Churches, Sunflowers, and Long Summers", 'zh-cn': "向日葵的教会与漫长的暑假" }, // r161088
  v10957: { en: "HAPYMAHER" }, // r47516
  v18852: { en: "Amatsutsumi" }, // r64745
  v19073: { en: "Senren＊Banka", 'zh-cn': "千恋＊万花" }, // r52360
  v88: { 'zh-cn': "悠久之翼" }, // r100907
  v10680: { 'zh-cn': "近月少女的礼仪" }, // r77230
  v12246: { 'zh-cn': "少女理论及其周边 -École de Paris-" }, // r112220
  v15293: { 'zh-cn': "近月少女的礼仪2" }, // r133072
  v17516: { 'zh-cn': "想要传达给你的爱恋" }, // r100672
  v22313: { 'zh-cn': "樱花，萌放。-as the Night's, Reincarnation-" }, // r62798
  r52360: { en: "Senren＊Banka", 'zh-cn': "千恋＊万花" }, // r52360
  r100907: { 'zh-cn': "悠久之翼 - 前篇" }, // r100907
  r160091: { en: "STEINS;GATE Octet of Shifting Space", 'zh-cn': "STEINS;GATE 変移空间的八比特" }, // r160091
  r161088: { 'zh-cn': "向日葵的教会与漫长的暑假" }, // r161088
  r167628: { 'zh-cn': "樱之诗 −于樱之森上飞舞− Demo" }, // r167628
};

export function displayTitle(id: string, source: VndbTitle, locale: Locale) {
  const original = source.alttitle || source.title;
  const translations = names[id] ?? {};
  const title = translations[locale] ?? original;
  return {
    ...source,
    title,
    alttitle: title === original ? null : original,
    aliases: [...new Set([original, source.title, ...Object.values(translations)])],
  };
}
