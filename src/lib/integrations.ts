import type { MatrixCore } from './site-data.ts';
import type { Locale } from './i18n.ts';

// Portal-only inventory. A verified build does not create an install target.
// Group five logical cores for discovery without adding an installable package to the catalog.
const vnRevival = [
  ['overflow-adv2', 'Overflow ADV2'], ['overflow-adv3', 'Overflow ADV3'],
  ['overflow-mainsys', 'Overflow MAINSYS'], ['overflow-mainsystem', 'Overflow MainSystem'],
  ['topcat-tcd3', 'TOPCAT TCD3'],
].map(([family_id, family_name]) => ({id: `shinki.${family_id}.vnr`, family_id, family_name}));

const rows = [
  ['mahoyo-steam-android-port', 'Mahoyo', 'hunex-gge', 'HUNEX General Game Engine', 'Android', 'david419kr/mahoyo-steam-android-port'],
  ['system3-sdl2', 'System3-sdl2', 'alice-system123', 'AliceSoft System 1–3', 'Windows · Web'],
  ['xsystem4', 'xsystem4', 'system4', 'AliceSoft System4.X', 'Windows'],
  ['ai5-sdl2', 'AI5-SDL2', 'ai5win', 'AI5WIN', 'Windows · Linux'],
  ['onscripter-yuri', 'ONScripter Yuri', 'onscripter', 'NScripter / ONScripter', 'Windows · Linux · Web', undefined, [], 'OnscripterYuri'],
  ['VNRevival', 'VNRevival', 'vnrevival', 'Overflow / TOPCAT', 'Windows · Web', 'Yamato6/VNRevival', vnRevival],
] as const;

export const integrations: MatrixCore[] = rows.map(([plugin_id, core, engineKey, family, candidatePlatforms, source, logical = [], repository = plugin_id]) => ({
  plugin_id, core, engineKey, family, candidatePlatforms,
  targets: [], logical_cores: [...logical],
  license: '', version: null, revision: null, revision_repo: null,
  repo: 'https://github.com/Project-Shinkirou/' + repository,
  release: null, adapter_branch: null, identity: null, publish_blocked: null,
  upstream: source ? 'https://github.com/' + source : null,
}));

export const kidNote = {
  'zh-cn': '已测试 Never7 PC、Never7 PSP 英文补丁版和 Ever17 PSP。请用 Manager 0.8.1 或更高版本打开解包后的 PSP 文件夹。PC 版部分图片缺失，英补版部分对白引用越界。桌面端播放影片需设置 KID_ENGINE_FFMPEG。',
  en: 'Tested Never7 PC, English-patched Never7 PSP and Ever17 PSP. Open extracted PSP folders in Manager 0.8.1 or later. Some PC images are missing and the English patch has invalid dialogue references. Set KID_ENGINE_FFMPEG for desktop movie playback.',
  ja: 'Never7 PC 版、Never7 PSP 英語パッチ版、Ever17 PSP 版で動作確認済み。PSP 版は Manager 0.8.1 以降で展開済みフォルダーを開いてください。PC 版の一部画像と英語パッチ版の一部台詞に問題があります。PC での動画再生には KID_ENGINE_FFMPEG を設定してください。',
};

export const packageNote = (locale: Locale, platforms: string) => ({
  'zh-cn': `已接入，暂无正式安装包。候选包检查覆盖 ${platforms}。检查包括包结构、加载或合成测试，原版游戏尚未验证。`,
  en: `Integrated. No official package yet. Candidate checks on ${platforms} cover packaging, loading or synthetic tests. Original games remain unverified.`,
  ja: `統合済み。正式パッケージは未公開です。${platforms} で候補版の構成、読み込み、合成データのいずれかを確認しました。原作ゲームは未検証です。`,
})[locale];
