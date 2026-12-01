// The SQLittle user guide. Built and published to the microsite at
// apps.tarwin.art/sqlittle/docs/ by scripts/publish-docs.sh; preview with
// `npm run docs:dev`.
import { defineConfig } from 'vitepress';
import markdownExtras from './markdown';

export default defineConfig({
  title: 'SQLittle Guide',
  description: 'How to use SQLittle, a small, quick SQLite browser and editor for macOS, Windows and Linux.',
  base: '/sqlittle/docs/',
  lang: 'en',
  cleanUrls: true,
  // ::: tabs / pagelink / download / carousel / embed, image captions + zoom
  markdown: { config: markdownExtras },
  lastUpdated: false,
  head: [
    ['link', { rel: 'icon', href: '/sqlittle/docs/icon.png', type: 'image/png' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.googleapis.com' }],
    ['link', { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' }],
    [
      'link',
      {
        rel: 'stylesheet',
        href: 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700&family=JetBrains+Mono:wght@400;600&display=swap',
      },
    ],
  ],
  themeConfig: {
    logo: '/icon.png',
    // The logo and title lead back to the app's page on the main site.
    logoLink: { link: 'https://apps.tarwin.art/sqlittle/', target: '_self' },
    siteTitle: 'SQLittle',
    nav: [
      { text: 'Download', link: 'https://apps.tarwin.art/sqlittle/' },
    ],
    sidebar: [
      {
        text: 'Start here',
        items: [
          { text: 'Getting started', link: '/' },
          { text: 'Databases, tabs and windows', link: '/databases' },
        ],
      },
      {
        text: 'Data',
        items: [
          { text: 'Browsing tables', link: '/browsing' },
          { text: 'Editing rows', link: '/editing' },
          { text: 'The value inspector', link: '/inspector' },
        ],
      },
      {
        text: 'SQL',
        items: [
          { text: 'Writing queries', link: '/queries' },
          { text: 'Ask AI', link: '/ask-ai' },
        ],
      },
      {
        text: 'Schema',
        items: [
          { text: 'Designing tables', link: '/designing' },
          { text: 'Indexes, views and triggers', link: '/indexes-views-triggers' },
          { text: 'Statistics and the diagram', link: '/understanding' },
          { text: 'Database info and maintenance', link: '/maintenance' },
        ],
      },
      {
        text: 'More',
        items: [
          { text: 'Importing and exporting', link: '/import-export' },
          { text: 'Keyboard shortcuts', link: '/shortcuts' },
          { text: 'Settings', link: '/settings' },
          { text: 'SQLite notes', link: '/sqlite-notes' },
        ],
      },
    ],
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/tarwin/sqlittle' }],
    outline: { level: [2, 3], label: 'On this page' },
    docFooter: { prev: 'Previous', next: 'Next' },
    footer: { message: 'SQLittle is free, by Tarwin Stroh-Spijer.' },
  },
});
