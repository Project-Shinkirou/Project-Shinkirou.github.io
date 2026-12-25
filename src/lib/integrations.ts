import type { MatrixCore } from './site-data.ts';
import type { Locale } from './i18n.ts';

// Portal-only inventory. A verified build does not create an install target.
const rows = [
  ['system3-sdl2', 'System3-sdl2', 'alice-system123', 'AliceSoft System 1–3', 'Windows · Web'],
  ['shinki-emu-xsystem35', 'xsystem35-sdl2', 'system35', 'AliceSoft System 3.5–3.9', 'Windows · Linux · Web'],
  ['xsystem4', 'xsystem4', 'system4', 'AliceSoft System4.X', 'Windows'],
  ['ai5-sdl2', 'AI5-SDL2', 'ai5win', 'AI5WIN', 'Windows · Linux'],
  ['onscripter-yuri', 'ONScripter Yuri', 'onscripter', 'NScripter / ONScripter', 'Windows · Linux · Web'],
  ['yuka-rs', 'Yuka RS', 'yuka-system', 'Yuka System', 'Windows · Linux · Android · Web'],
  ['VNRevival', 'VNRevival', 'vnrevival', 'Overflow / TOPCAT', 'Windows · Web'],
];

// Group five logical cores for discovery without adding an installable package to the catalog.
const vnRevival = [
  ['overflow-adv2', 'Overflow ADV2'], ['overflow-adv3', 'Overflow ADV3'],
  ['overflow-mainsys', 'Overflow MAINSYS'], ['overflow-mainsystem', 'Overflow MainSystem'],
  ['topcat-tcd3', 'TOPCAT TCD3'],
].map(([family_id, family_name]) => ({id: `shinki.${family_id}.vnr`, family_id, family_name}));

export const integrations: MatrixCore[] = rows.map(([plugin_id, core, engineKey, family, candidatePlatforms]) => ({
  plugin_id, core, engineKey, family, candidatePlatforms,
  targets: [], static_manager_targets: [], logical_cores: plugin_id === 'VNRevival' ? vnRevival : [],
  license: '', version: null, revision: null, revision_repo: null,
  repo: plugin_id === 'VNRevival' ? 'https://github.com/Project-Shinkirou/VNRevival' : '',
  release: null, adapter_branch: null, identity: null, publish_blocked: null,
  upstream: plugin_id === 'VNRevival' ? 'https://github.com/Yamato6/VNRevival' : null,
}));

export const kidNote = {
  'zh-cn': '已测试 Never7 PC、Never7 PSP 英文补丁版和 Ever17 PSP。请用 Manager 0.8.1 或更高版本打开解包后的 PSP 文件夹。PC 版部分图片缺失，英补版部分对白引用越界。桌面端播放影片需设置 KID_ENGINE_FFMPEG。',
  en: 'Tested Never7 PC, English-patched Never7 PSP and Ever17 PSP. Open extracted PSP folders in Manager 0.8.1 or later. Some PC images are missing and the English patch has invalid dialogue references. Set KID_ENGINE_FFMPEG for desktop movie playback.',
  ja: 'Never7 PC 版、Never7 PSP 英語パッチ版、Ever17 PSP 版で動作確認済み。PSP 版は Manager 0.8.1 以降で展開済みフォルダーを開いてください。PC 版の一部画像と英語パッチ版の一部台詞に問題があります。PC での動画再生には KID_ENGINE_FFMPEG を設定してください。',
};

export const packageNote = (locale: Locale, platforms: string, id: string) => id === 'VNRevival' ? ({
  'zh-cn': 'ShinkiEMU 适配包含五个逻辑核心，尚未正式发布。',
  en: 'The ShinkiEMU adapter groups five logical cores and has not yet been released.',
  ja: '5 つの論理コアをまとめた ShinkiEMU 向けアダプターは未公開です。',
})[locale] : id === 'shinki-emu-xsystem35' ? ({
  'zh-cn': '0.1.0 已发布（Windows x64、Linux x64、Web）。请使用支持 system35 的 Manager 0.8.1 或更高版本。尚未列入安装目录，未验证原版游戏。',
  en: '0.1.0 is available for Windows x64, Linux x64 and Web. Use Manager 0.8.1 or later for system35 support. Not listed in the install catalog. Original games remain unverified.',
  ja: '0.1.0 公開済み（Windows x64、Linux x64、Web）。system35 に対応した Manager 0.8.1 以降を使用してください。インストール一覧には未掲載です。原作ゲームは未検証です。',
})[locale] : id === 'yuka-rs' ? ({
  'zh-cn': '0.1.0 已发布（Windows x64、Linux x64、Android arm64、Web）。尚未列入安装目录，未验证原版游戏。',
  en: '0.1.0 is available for Windows x64, Linux x64, Android arm64 and Web. Not yet in the install catalog. Original games remain unverified.',
  ja: '0.1.0 公開済み（Windows x64、Linux x64、Android arm64、Web）。インストール一覧には未掲載です。原作ゲームは未検証です。',
})[locale] : ({
  'zh-cn': `已接入，暂无正式安装包。候选包检查覆盖 ${platforms}。检查包括包结构、加载或合成测试，原版游戏尚未验证。`,
  en: `Integrated. No official package yet. Candidate checks on ${platforms} cover packaging, loading or synthetic tests. Original games remain unverified.`,
  ja: `統合済み。正式パッケージは未公開です。${platforms} で候補版の構成、読み込み、合成データのいずれかを確認しました。原作ゲームは未検証です。`,
})[locale];
