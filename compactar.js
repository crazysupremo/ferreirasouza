// npm run build: crea dist a partir de public, sin comentarios y con nombres cortos
const fs = require('node:fs'), crypto = require('node:crypto');
const { minify: js } = require('terser'), { minify: html } = require('html-minifier-terser');
(async () => {
  const lee = f => fs.readFileSync('public/' + f, 'utf8');
  const opciones = { ecma: 2022, compress: { passes: 2 }, format: { comments: false } };
  fs.mkdirSync('dist', { recursive: true });
  fs.writeFileSync('dist/taller.js', (await js(lee('taller.js'), { ...opciones, mangle: true })).code);
  const pagina = await html(lee('index.html'), { removeComments: true, collapseWhitespace: true, conservativeCollapse: true, minifyCSS: false, minifyJS: false });
  // Estilos y programa se compactan aparte
  const partes = pagina.split(/(<script>[\s\S]*?<\/script>)/), fuera = [];
  for (const p of partes) fuera.push(p.startsWith('<script>') ? '<script>' + (await js(p.slice(8, -9), { ...opciones, mangle: { toplevel: true } })).code.replace(/<\/script/gi, '<\\/script') + '</script>' : p.replace(/<style>([\s\S]*?)<\/style>/g, (_, c) => '<style>' + c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s*\n\s*/g, '') + '</style>'));
  fs.writeFileSync('dist/index.html', fuera.join(''));
  fs.writeFileSync('dist/.origen', crypto.createHash('sha256').update(['index.html', 'taller.js'].map(f => lee(f).replace(/\r\n/g, '\n')).join('\0')).digest('hex'));
  console.log('dist listo');
})().catch(e => { console.error(e); process.exit(1); });
