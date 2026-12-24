import type { MatrixCore } from './site-data.ts';
import type { Locale } from './i18n.ts';

// Portal-only inventory. A verified build does not create an install target.
const rows = [
  ['shinki.emu.kid-engine', 'KID Engine', 'kid-engine', 'KID', 'Windows x64'],
  ['system3-sdl2', 'System3-sdl2', 'alice-system123', 'AliceSoft System 1–3', 'Windows · Web'],
  ['shinki-emu-xsystem35', 'xsystem35-sdl2', 'system35', 'AliceSoft System 3.5–3.9', 'Windows · Linux · Web'],
  ['xsystem4', 'xsystem4', 'system4', 'AliceSoft System4.X', 'Windows'],
  ['ai5-sdl2', 'AI5-SDL2', 'ai5win', 'AI5WIN', 'Windows · Linux'],
  ['onscripter-yuri', 'ONScripter Yuri', 'onscripter', 'NScripter / ONScripter', 'Windows · Linux · Web'],
  ['yuka-rs', 'Yuka RS', 'yuka-system', 'Yuka System', 'Windows · Linux · Android · Web'],
  ...[
    ['overflow-adv2', 'Overflow ADV2'], ['overflow-adv3', 'Overflow ADV3'],
    ['overflow-mainsys', 'Overflow MAINSYS'], ['overflow-mainsystem', 'Overflow MainSystem'],
    ['topcat-tcd3', 'TOPCAT TCD3'],
  ].map(([key, name]) => [`shinki.${key}.vnr`, `VNRevival · ${name}`, key, name, 'Windows · Web']),
];

export const integrations: MatrixCore[] = rows.map(([plugin_id, core, engineKey, family, candidatePlatforms]) => ({
  plugin_id, core, engineKey, family, candidatePlatforms,
  targets: [], static_manager_targets: [], logical_cores: [],
  license: '', repo: '', version: null, revision: null, revision_repo: null,
  release: null, upstream: null, adapter_branch: null, identity: null, publish_blocked: null,
}));

export const packageNote = (locale: Locale, platforms: string, id: string) => id === 'shinki.emu.kid-engine' ? ({
  'zh-cn': '0.1.0 支持 Windows x64。已测试 Never7 PC、Never7 PSP 英文补丁版和 Ever17 PSP。PSP 请打开解包目录，需包含 54655344 识别改动的 Manager。PC 部分图片缺失，英补版部分对白引用越界。影片需配置 KID_ENGINE_FFMPEG。',
  en: '0.1.0 for Windows x64. Tested Never7 PC, English-patched Never7 PSP and Ever17 PSP. Open extracted PSP folders with a Manager containing 54655344. Some PC images are missing and the English patch has invalid dialogue references. Set KID_ENGINE_FFMPEG for movies.',
  ja: '0.1.0 は Windows x64 用です。Never7 PC 版、Never7 PSP 英語パッチ版、Ever17 PSP 版で動作確認済み。PSP は変更 54655344 を含む Manager で展開済みフォルダーを開きます。PC 版の一部画像と英語パッチ版の一部台詞に問題があります。動画には KID_ENGINE_FFMPEG の設定が必要です。',
})[locale] : id === 'shinki-emu-xsystem35' ? ({
  'zh-cn': '0.1.0 已发布（Windows x64、Linux x64、Web）。需要已注册 system35 的 Manager，0.7.0 不支持。尚未列入安装目录，未验证原版游戏。',
  en: '0.1.0 is available for Windows x64, Linux x64 and Web. Requires a Manager with system35 registered. Manager 0.7.0 lacks this support. Not listed in the install catalog. Original games remain unverified.',
  ja: '0.1.0 公開済み（Windows x64、Linux x64、Web）。system35 登録済みの Manager が必要です。0.7.0 は非対応です。インストール一覧には未掲載です。原作ゲームは未検証です。',
})[locale] : id === 'yuka-rs' ? ({
  'zh-cn': '0.1.0 已发布（Windows x64、Linux x64、Android arm64、Web）。尚未列入安装目录，未验证原版游戏。',
  en: '0.1.0 is available for Windows x64, Linux x64, Android arm64 and Web. Not yet in the install catalog. Original games remain unverified.',
  ja: '0.1.0 公開済み（Windows x64、Linux x64、Android arm64、Web）。インストール一覧には未掲載です。原作ゲームは未検証です。',
})[locale] : ({
  'zh-cn': `已接入，暂无正式安装包。候选包检查覆盖 ${platforms}。检查包括包结构、加载或合成测试，原版游戏尚未验证。`,
  en: `Integrated. No official package yet. Candidate checks on ${platforms} cover packaging, loading or synthetic tests. Original games remain unverified.`,
  ja: `統合済み。正式パッケージは未公開です。${platforms} で候補版の構成、読み込み、合成データのいずれかを確認しました。原作ゲームは未検証です。`,
})[locale];
