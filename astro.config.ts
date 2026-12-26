import { existsSync } from 'node:fs';
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

// Smaller fixture and older source snapshots can omit newer guides.
function availableGuides(...names: string[]) {
  return names
    .filter((name) => existsSync(`src/content/docs/zh-cn/shinkiemu/docs/${name}.md`))
    .map((name) => `shinkiemu/docs/${name}`);
}

// Static trilingual portal (zh-cn, en, ja). Product pages use src/layouts/ProductLayout.astro;
// documentation stays on Starlight. Data and product docs are prepared by
// `scripts/prebuild.ts` (run through `npm run prepare-site`) before Astro runs.
export default defineConfig({
  site: 'https://project-shinkirou.github.io',
  trailingSlash: 'always',
  integrations: [
    starlight({
      title: 'Project-Shinkirou',
      description:
        'ShinkiEMU 与 RoukakuEngine 的组织门户 / Organization portal for ShinkiEMU and RoukakuEngine / ShinkiEMU と RoukakuEngine の組織ポータル',
      logo: { src: './src/assets/logo-mark.svg', alt: '' },
      favicon: '/favicon.svg',
      defaultLocale: 'zh-cn',
      locales: {
        'zh-cn': { label: '简体中文', lang: 'zh-CN' },
        en: { label: 'English', lang: 'en' },
        ja: { label: '日本語', lang: 'ja' },
      },
      head: [
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'meta', attrs: { property: 'og:image', content: 'https://project-shinkirou.github.io/og.png' } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { name: 'twitter:image', content: 'https://project-shinkirou.github.io/og.png' } },
      ],
      social: [{ icon: 'github', label: 'GitHub', href: 'https://github.com/Project-Shinkirou' }],
      sidebar: [
        {
          label: 'ShinkiEMU',
          items: [
            { label: '产品主页', translations: { en: 'Product page', ja: '製品ページ' }, link: '/shinkiemu/' },
            { label: '兼容性', translations: { en: 'Compatibility', ja: '互換性' }, link: '/shinkiemu/compatibility/' },
            { label: '核心', translations: { en: 'Cores', ja: 'コア' }, link: '/shinkiemu/cores/' },
            { label: '补丁', translations: { en: 'Patches', ja: 'パッチ' }, link: '/shinkiemu/patches/' },
            { label: '常见问题', translations: { en: 'FAQ', ja: 'よくある質問' }, link: '/shinkiemu/faq/' },
            { label: '项目状态', translations: { en: 'Project status', ja: 'プロジェクトの状況' }, link: '/status/' },
            {
              label: '文档',
              translations: { en: 'Documentation', ja: 'ドキュメント' },
              collapsed: false,
              items: [
                'shinkiemu/docs',
                'shinkiemu/docs/quick-start',
                'shinkiemu/docs/user-guide',
                ...availableGuides('mobile-guide'),
                'shinkiemu/docs/troubleshooting',
                ...availableGuides('community-guide'),
                'shinkiemu/docs/contributing',
                'shinkiemu/docs/metadata',
                ...availableGuides('architecture'),
                'shinkiemu/docs/build-and-release',
                {
                  label: '平台与构建矩阵',
                  translations: { en: 'Platform and build matrix', ja: 'プラットフォームとビルドマトリクス' },
                  link: '/shinkiemu/docs/platforms/',
                },
                'shinkiemu/docs/core-abi',
                ...availableGuides('core-development', 'shared-runtime', 'corekit-v4', 'patch-authoring'),
                'shinkiemu/docs/headless',
                ...availableGuides('cli-reference'),
                'shinkiemu/docs/release-runbook',
                {
                  label: '发布说明',
                  translations: { en: 'Release notes', ja: 'リリースノート' },
                  collapsed: true,
                  items: [{ autogenerate: { directory: 'shinkiemu/docs/releases' } }],
                },
                {
                  label: '各核心说明',
                  translations: { en: 'Core notes', ja: 'コア別の説明' },
                  collapsed: true,
                  items: [{ autogenerate: { directory: 'shinkiemu/docs/cores' } }],
                },
              ],
            },
          ],
        },
        {
          label: 'RoukakuEngine',
          items: [
            { label: '产品主页', translations: { en: 'Product page', ja: '製品ページ' }, link: '/roukaku/' },
            {
              label: '文档',
              translations: { en: 'Documentation', ja: 'ドキュメント' },
              collapsed: false,
              items: [{ autogenerate: { directory: 'roukaku/docs' } }],
            },
          ],
        },
      ],
      // theme.css holds the shared mirage-night tokens; starlight.css maps them
      // onto Starlight's variables.
      customCss: ['./src/styles/theme.css', './src/styles/starlight.css'],
      credits: false,
      lastUpdated: false,
      // src/pages/404.astro is the trilingual replacement.
      disable404Route: true,
      pagination: false,
      components: {
        Banner: './src/components/starlight/Banner.astro',
        Footer: './src/components/starlight/Footer.astro',
        ThemeProvider: './src/components/starlight/ThemeProvider.astro',
        ThemeSelect: './src/components/starlight/ThemeSelect.astro',
      },
    }),
  ],
});
