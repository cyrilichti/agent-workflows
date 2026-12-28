import starlight from '@astrojs/starlight'
import { defineConfig } from 'astro/config'
import starlightThemeBlack from 'starlight-theme-black'

export default defineConfig({
  site: 'https://cyrilichti.github.io',
  base: '/agent-workflows',
  srcDir: './docs',
  integrations: [
    starlight({
      title: 'Agent Workflows',
      logo: {
        light: './docs/assets/agent-workflows-logo.svg',
        dark: './docs/assets/agent-workflows-logo-dark.svg',
        alt: '',
      },
      favicon: '/favicon.svg',
      description:
        'Move from work item to merged request with delivery skills that route specialized work, keep mutations explicit, and synchronize your providers.',
      customCss: ['./docs/styles/custom.css'],
      editLink: {
        baseUrl:
          'https://github.com/cyrilichti/agent-workflows/edit/main/',
      },
      lastUpdated: true,
      plugins: [
        starlightThemeBlack({
          navLinks: [
            {
              label: 'Installation',
              link: '/installation/',
            },
            {
              label: 'Providers',
              link: '/providers/',
            },
            {
              label: 'Skills',
              link: '/skills/',
            },
            {
              label: 'Orchestration',
              link: '/orchestration/',
            },
          ],
        }),
      ],
      sidebar: [
        {
          label: 'Skills',
          items: [
            { label: 'Overview', slug: 'skills' },
            { label: '/propose', slug: 'skills/propose' },
            { label: '/write', slug: 'skills/write' },
            { label: '/refine', slug: 'skills/refine' },
            { label: '/plan', slug: 'skills/plan' },
            { label: '/hotfix', slug: 'skills/hotfix' },
            { label: '/pick', slug: 'skills/pick' },
            { label: '/sandbox', slug: 'skills/sandbox' },
            { label: '/guidelines', slug: 'skills/guidelines' },
            { label: '/feedback', slug: 'skills/feedback' },
            { label: '/preview', slug: 'skills/preview' },
            { label: '/work', slug: 'skills/work' },
            { label: '/ready', slug: 'skills/ready' },
            { label: '/inspect', slug: 'skills/inspect' },
            { label: '/done', slug: 'skills/done' },
            { label: '/conversation', slug: 'skills/conversation' },
          ],
        },
        {
          label: 'Orchestration',
          items: [
            { label: 'Overview', slug: 'orchestration' },
            { label: 'Work', slug: 'orchestration/work' },
            { label: 'Sandbox', slug: 'orchestration/sandbox' },
            { label: 'Clean', slug: 'orchestration/cleanup' },
            { label: 'Conversation', slug: 'orchestration/conversation' },
          ],
        },
      ],
      social: [
        {
          href: 'https://github.com/cyrilichti/agent-workflows',
          icon: 'github',
          label: 'GitHub',
        },
      ],
    }),
  ],
})
