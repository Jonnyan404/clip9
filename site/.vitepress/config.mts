import { defineConfig } from 'vitepress'

// GitHub Pages 上落地页在 `/clip9/`，文档站在 `/clip9/docs/`。
// 改这个值时要同步 `.github/workflows/pages.yml` 里的拼装目录。
const BASE = '/clip9/docs/'
const REPO = 'https://github.com/Jonnyan404/clip9'
const DOCS_SPEC = 'https://jonnyan404.github.io/clip9/spec.html'

const zhSidebar = [
  {
    text: '安装指南',
    items: [
      { text: '选择安装方式', link: '/install/' },
      { text: 'Docker 部署', link: '/install/docker' },
      { text: 'NAS 与 fnOS', link: '/install/nas' },
      { text: 'OpenWrt 路由器', link: '/install/openwrt' },
      { text: '独立二进制', link: '/install/binary' },
      { text: 'Homebrew', link: '/install/homebrew' },
      { text: 'Cloudflare Workers', link: '/install/workers' },
      { text: '前后端分离部署', link: '/install/split' },
      { text: 'Android 手机当服务端', link: '/install/android' },
      { text: '其他方式', link: '/install/other' },
    ],
  },
  {
    text: '进阶配置',
    items: [
      { text: 'HTTPS 与反向代理', link: '/install/https' },
      { text: '配置参考', link: '/install/config' },
      { text: '从 Go 版迁移', link: '/install/migrate' },
      { text: '常见问题与排错', link: '/install/troubleshoot' },
    ],
  },
  {
    text: '参考',
    items: [
      { text: 'API 规格（Redoc）', link: DOCS_SPEC },
      { text: 'GitHub Releases', link: `${REPO}/releases` },
    ],
  },
]

const enSidebar = [
  {
    text: 'Install guide',
    items: [
      { text: 'Choose an install method', link: '/en/install/' },
      { text: 'Docker', link: '/en/install/docker' },
      { text: 'NAS & fnOS', link: '/en/install/nas' },
      { text: 'OpenWrt router', link: '/en/install/openwrt' },
      { text: 'Standalone binary', link: '/en/install/binary' },
      { text: 'Homebrew', link: '/en/install/homebrew' },
      { text: 'Cloudflare Workers', link: '/en/install/workers' },
      { text: 'Split deployment', link: '/en/install/split' },
      { text: 'Android as a server', link: '/en/install/android' },
      { text: 'Other methods', link: '/en/install/other' },
    ],
  },
  {
    text: 'Advanced',
    items: [
      { text: 'HTTPS & reverse proxy', link: '/en/install/https' },
      { text: 'Configuration reference', link: '/en/install/config' },
      { text: 'Migrate from Go', link: '/en/install/migrate' },
      { text: 'Troubleshooting', link: '/en/install/troubleshoot' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'API spec (Redoc)', link: DOCS_SPEC },
      { text: 'GitHub Releases', link: `${REPO}/releases` },
    ],
  },
]

export default defineConfig({
  base: BASE,
  lang: 'zh-CN',
  title: 'clip9 文档',
  description: '自托管跨设备剪贴板 clip9 的安装、配置与排错文档。',
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}logo.svg` }]],
  cleanUrls: false,
  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      title: 'clip9 文档',
      description: '自托管跨设备剪贴板 clip9 的安装、配置与排错文档。',
      themeConfig: {
        nav: [
          { text: '安装指南', link: '/install/', activeMatch: '/install/' },
          { text: '配置参考', link: '/install/config' },
          { text: '排错', link: '/install/troubleshoot' },
          { text: 'API', link: DOCS_SPEC },
        ],
        sidebar: zhSidebar,
        outline: { level: [2, 3], label: '本页目录' },
        docFooter: { prev: '上一页', next: '下一页' },
        returnToTopLabel: '回到顶部',
        sidebarMenuLabel: '菜单',
        darkModeSwitchLabel: '外观',
        lightModeSwitchTitle: '切换到浅色模式',
        darkModeSwitchTitle: '切换到深色模式',
        langMenuLabel: '切换语言',
        editLink: {
          pattern: `${REPO}/edit/main/site/:path`,
          text: '在 GitHub 上编辑此页',
        },
      },
    },
    en: {
      label: 'English',
      lang: 'en-US',
      link: '/en/',
      title: 'clip9 Docs',
      description: 'Installation, configuration and troubleshooting docs for clip9.',
      themeConfig: {
        nav: [
          { text: 'Install', link: '/en/install/', activeMatch: '/en/install/' },
          { text: 'Configuration', link: '/en/install/config' },
          { text: 'Troubleshooting', link: '/en/install/troubleshoot' },
          { text: 'API', link: DOCS_SPEC },
        ],
        sidebar: enSidebar,
        outline: { level: [2, 3], label: 'On this page' },
        docFooter: { prev: 'Previous page', next: 'Next page' },
        returnToTopLabel: 'Return to top',
        sidebarMenuLabel: 'Menu',
        darkModeSwitchLabel: 'Appearance',
        lightModeSwitchTitle: 'Switch to light mode',
        darkModeSwitchTitle: 'Switch to dark mode',
        langMenuLabel: 'Change language',
        editLink: {
          pattern: `${REPO}/edit/main/site/:path`,
          text: 'Edit this page on GitHub',
        },
      },
    },
  },
  themeConfig: {
    logo: '/logo.svg',
    siteTitle: 'clip9',
    socialLinks: [{ icon: 'github', link: REPO }],
    search: {
      provider: 'local',
      options: {
        detailedView: true,
        locales: {
          root: {
            translations: {
              button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
              modal: {
                noResultsText: '没有找到结果',
                resetButtonTitle: '清除搜索',
                footer: {
                  selectText: '选择',
                  navigateText: '切换',
                  closeText: '关闭',
                },
              },
            },
          },
          en: {
            translations: {
              button: { buttonText: 'Search docs', buttonAriaLabel: 'Search docs' },
              modal: {
                noResultsText: 'No results found',
                resetButtonTitle: 'Reset search',
                footer: {
                  selectText: 'to select',
                  navigateText: 'to navigate',
                  closeText: 'to close',
                },
              },
            },
          },
        },
      },
    },
  },
})
