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
  ['mahoyo-steam-android-port', 'hunex-gge', 'HUNEX General Game Engine', 'Android', 'david419kr/mahoyo-steam-android-port'],
  ['system3-sdl2', 'alice-system123', 'AliceSoft System 1–3', 'Windows · Web'],
  ['xsystem4', 'system4', 'AliceSoft System4.X', 'Windows'],
  ['ai5-sdl2', 'ai5win', 'AI5WIN', 'Windows · Linux'],
  ['onscripter-yuri', 'onscripter', 'NScripter / ONScripter', 'Windows · Linux · Web', undefined, [], 'OnscripterYuri'],
  ['VNRevival', 'vnrevival', 'Overflow / TOPCAT', 'Windows · Web', 'Yamato6/VNRevival', vnRevival],
] as const;

export const integrations: MatrixCore[] = rows.map(([plugin_id, engineKey, family, candidatePlatforms, source, logical = [], repository = plugin_id]) => ({
  plugin_id, core: plugin_id, engineKey, family, candidatePlatforms,
  targets: [], logical_cores: [...logical],
  license: '', version: null, revision: null, revision_repo: null,
  repo: 'https://github.com/Project-Shinkirou/' + repository,
  release: null, adapter_branch: null, identity: null, publish_blocked: null,
  upstream: source ? 'https://github.com/' + source : null,
}));

export const packageNote = (locale: Locale, platforms: string) => ({
  'zh-cn': `已接入，暂无正式安装包。候选包检查覆盖 ${platforms}。检查包括包结构、加载或合成测试，原版游戏尚未验证。`,
  en: `Integrated. No official package yet. Candidate checks on ${platforms} cover packaging, loading or synthetic tests. Original games remain unverified.`,
  ja: `統合済み。正式パッケージは未公開です。${platforms} で候補版の構成、読み込み、合成データのいずれかを確認しました。原作ゲームは未検証です。`,
})[locale];
