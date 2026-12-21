const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { build, names } = require('../scripts/build-en.cjs');

const root = path.join(__dirname, '..');
const HOST = 'https://www.somosreino.org';
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'somos-en-'));
build(out);
after(() => fs.rmSync(out, { recursive: true, force: true }));
const en = Object.fromEntries(names.map(n => [n, fs.readFileSync(path.join(out, n + '.html'), 'utf8')]));
const es = Object.fromEntries(names.map(n => [n, fs.readFileSync(path.join(root, n + '.html'), 'utf8')]));
const url = (n, lang) => HOST + (lang === 'en' ? (n === 'index' ? '/en' : '/en/' + n) : (n === 'index' ? '/' : '/' + n));
const markup = html => html.replace(/<script[\s\S]*?<\/script>/g, '');

test('every public page exists in both languages, cross-linked and in the sitemap', () => {
  const sitemap = fs.readFileSync(path.join(root, 'sitemap.xml'), 'utf8');
  for (const n of names.filter(n => n !== 'settings')) {
    for (const [lang, html] of [['es', es[n]], ['en', en[n]]]) {
      assert.ok(html.includes(`<html lang="${lang}">`), n);
      assert.ok(html.includes(`<link rel="canonical" href="${url(n, lang)}" />`), n + ' canonical ' + lang);
      assert.ok(html.includes(`hreflang="es" href="${url(n, 'es')}"`), n);
      assert.ok(html.includes(`hreflang="en" href="${url(n, 'en')}"`), n);
      assert.ok(sitemap.includes(`<loc>${url(n, lang)}</loc>`), n + ' sitemap ' + lang);
    }
  }
});

test('English pages show the English text', () => {
  assert.match(en.index, /<span data-en="A Kingdom">A Kingdom<\/span>/);
  assert.match(en.index, /<h2 class="display" data-en="What's <em>coming up<\/em>">What's <em>coming up<\/em><\/h2>/);
  for (const n of names) {
    assert.doesNotMatch(markup(en[n]), />(Nosotros|Eventos|Sermones|Petición de oración|Registrarse|Primera vez aquí)</, n);
    assert.equal((en[n].match(/<\/?[a-z]/g) || []).length > 100, true);
  }
});

test('English pages link to English pages and to files that exist', () => {
  for (const n of names) {
    for (const [, link] of markup(en[n]).matchAll(/(?:href|src|srcset|data-d|data-m)="([^"]*)"/g)) {
      if (/^(#|mailto:|https?:\/\/(?!www\.somosreino\.org))/.test(link)) continue;
      const p = link.replace(HOST, '').split('#')[0];
      assert.ok(p.startsWith('/'), `${n}: relative ${link}`);
      if (/\.\w+$/.test(p)) assert.ok(fs.existsSync(path.join(root, p)), `${n}: ${link}`);
      else if (!markup(en[n]).includes(`hreflang="es" href="${link}"`) && !en[n].includes(`hreflang="x-default" href="${link}"`)) {
        assert.ok(p === '/en' || names.includes(p.replace('/en/', '')) && p.startsWith('/en/'), `${n}: ${link}`);
      }
    }
  }
});

test('English structured data is English, including every event', () => {
  for (const n of names) {
    const m = en[n].match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (!m) continue;
    const graph = JSON.parse(m[1])['@graph'];
    for (const node of graph) {
      if (node['@type'] === 'Event') assert.ok(node.description, 'add English for ' + node.name);
      if (node.description) assert.doesNotMatch(node.description, /iglesia|domingo|entrada|viernes/i);
    }
  }
});

function visit(pathname, saved) {
  let went = null;
  const store = saved ? { 'somos-reino-lang': saved } : {};
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(root, 'lang.js'), 'utf8'), {
    window,
    location: { pathname, search: '?a=1', hash: '#x', replace: u => { went = u; } },
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
  });
  return { go: l => { window.SomosLang.go(l); return went; }, went: () => went };
}

test('language switch goes to the matching page and the choice sticks', () => {
  assert.equal(visit('/events').go('en'), '/en/events?a=1#x');
  assert.equal(visit('/').go('en'), '/en?a=1#x');
  assert.equal(visit('/en/events').go('es'), '/events?a=1#x');
  assert.equal(visit('/en').go('es'), '/?a=1#x');
  assert.equal(visit('/about', 'en').went(), '/en/about?a=1#x');
});

test('nobody is redirected without having chosen a language', () => {
  assert.equal(visit('/about').went(), null);
  assert.equal(visit('/en/about').went(), null);
  assert.equal(visit('/en/about', 'es').went(), null);
});
