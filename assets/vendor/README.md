# Bibliotecas de terceiros (self-hosted)

Arquivos copiados dos pacotes npm oficiais e servidos pelo próprio site: a CSP usa
`script-src 'self'`, sem CDN. Só são carregados quando o usuário clica em **Excel** ou **PDF**
(`assets/js/app/vendor-loader.js`), então não pesam na abertura da página.

| Pasta | Pacote | Versão | Licença | Uso |
|---|---|---|---|---|
| `exceljs/` | [`exceljs`](https://www.npmjs.com/package/exceljs) — `dist/exceljs.bare.min.js` | 4.4.0 | MIT | Exportação `.xlsx` com fórmulas |
| `snapdom/` | [`@zumer/snapdom`](https://www.npmjs.com/package/@zumer/snapdom) — `dist/snapdom.mjs` | 3.8.3 | MIT | Captura da página para o PDF |
| `snapdom-pdf/` | [`@zumer/snapdom-pdf`](https://www.npmjs.com/package/@zumer/snapdom-pdf) — `index.js` + `src/` | 1.0.2 | MIT | PDF vetorial em página única |
| `../fonts/` | [`@fontsource/outfit`](https://www.npmjs.com/package/@fontsource/outfit) e [`@fontsource/nunito-sans`](https://www.npmjs.com/package/@fontsource/nunito-sans) — `files/*-latin-*.woff2` | 5.3.0 | OFL-1.1 | Fontes da interface (embutidas no PDF) |

## Alteração local

Uma única linha, porque o site não tem bundler nem import map:

- `snapdom-pdf/src/furniture.js`, linha 14:
  `import { snapdom } from '@zumer/snapdom'` → `import { snapdom } from '../../snapdom/snapdom.mjs'`

Todo o resto é idêntico ao pacote publicado.

## SHA-256

```
b039e32bfb7164dadd84a6973b30200dc07e1b58e1f21c546378fca6920a1f94  exceljs/exceljs.bare.min.js
b093f425a4648c0975efdfe1d7b714ae70d432f8873a0fa8846acdd8276c3fbb  snapdom/snapdom.mjs
0c075c4912ee57548369a61f8a926c298bf75f0fc7820a55b9878c96dc60a22e  snapdom-pdf/src/furniture.js (com a alteração acima)
```

Para atualizar: baixe o `.tgz` com `npm pack <pacote>@<versão>`, copie os mesmos arquivos,
reaplique a alteração do `furniture.js`, confira os hashes e teste os dois botões de exportação.
