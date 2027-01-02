// 静的ファイルだけを配信する。cf deploy には dist/cloudflare を指定する。
export default {
  worker: {
    name: 'minatobi',
    compatibilityDate: '2026-01-01',
    domains: ['minatobi.cat-and-mountain.com'],
    workersDev: false,
    previewUrls: false,
  },
};
