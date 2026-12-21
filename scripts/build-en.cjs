// Builds the English pages (/en/...) from the Spanish ones, using the data-en*
// attributes already in the HTML plus the head text below. Vercel runs this on
// every deploy (buildCommand in vercel.json), so en/ is never edited by hand.
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const HOST = 'https://www.somosreino.org';

// Title and description per page, plus English for structured-data text.
const PAGES = {
  index: {
    title: 'Somos Reino Church — Bilingual Church in Kissimmee, FL',
    description: 'Somos Reino is a bilingual church in Kissimmee, FL. Sunday celebration at 11:00 AM and Wednesday discipleship at 7:30 PM. There’s a place for you.',
  },
  about: {
    title: 'About Us — Somos Reino Church in Kissimmee, FL',
    description: 'Meet Somos Reino, a bilingual church family in Kissimmee, FL: real worship, deep relationships and a city transformed by the Kingdom of God.',
  },
  events: {
    title: 'Events — Somos Reino Church, Kissimmee, FL',
    description: 'Upcoming events and weekly gatherings at Somos Reino in Kissimmee, FL: Sunday celebration, Wednesday discipleship and more.',
  },
  sermons: {
    title: 'Sermons — Messages from Somos Reino Church, Kissimmee, FL',
    description: 'Every Somos Reino message, right here. Watch and listen to the latest sermons from our church in Kissimmee, FL.',
  },
  give: {
    title: 'Give Online — Somos Reino Church, Kissimmee, FL',
    description: 'Giving is an act of faith. Your generosity keeps the gospel moving in Kissimmee, FL. Give securely online to Somos Reino.',
  },
  prayer: {
    title: 'Prayer Request — Somos Reino Church, Kissimmee, FL',
    description: 'Share your prayer request with Somos Reino, a church in Kissimmee, FL. Our team will receive it with care and we’ll be praying for you.',
  },
  welcome: {
    title: 'New Here — Somos Reino Church, Kissimmee, FL',
    description: 'First time at Somos Reino, a bilingual church in Kissimmee, FL? Tell us a little about yourself so we can say hello and walk with you.',
  },
  settings: {
    title: 'Settings — Somos Reino',
    description: 'Somos Reino settings: reduce motion on the page.',
  },
};

const CHURCH = 'Somos Reino is a bilingual (Spanish and English) church in Kissimmee, Florida: real worship, deep relationships and a city transformed by the Kingdom of God. Sunday celebration at 11:00 AM and Wednesday discipleship at 7:30 PM.';
const CRUMBS = {
  'Inicio': 'Home', 'Nosotros': 'About us', 'Eventos': 'Events', 'Sermones': 'Sermons',
  'Dar': 'Give', 'Petición de oración': 'Prayer request',
};
const EVENTS = {
  'Frutos': 'Special event at Somos Reino in Kissimmee, FL. Wednesday, 7:30 PM.',
  'Ensanchamiento 2027': 'Special event at Somos Reino in Kissimmee, FL. Sunday, 11:00 AM.',
  'Mujer Clara': 'Saturday, 10:00 AM – 2:00 PM. Free, with registration.',
  'La Imagen de Dios': 'Men’s Conference with Apostle Luis Pérez and Pastor Erick Vargas. Friday, 7:00 PM. $20 per person.',
  'Primicias': 'Primicias (First Fruits) Sunday with special guest Apostle Luis Pérez. 11:00 AM.',
};

const names = Object.keys(PAGES);
const enPath = p => (p === '/' ? '/en' : '/en' + p);
const decode = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function need(value, what) {
  if (!value) throw new Error('build-en: no English text for ' + what);
  return value;
}

// /about -> /en/about. Files, /api, other sites and in-page links are left alone.
function pageLink(href) {
  const m = href.match(/^(https:\/\/www\.somosreino\.org)?\/?([a-z]*)(#.*)?$/);
  if (!m || href.startsWith('#') || href === '') return null;
  if (m[2] && !names.includes(m[2])) return null;
  return (m[1] || '') + enPath('/' + m[2]) + (m[3] || '');
}

// Swap the contents of every data-en element for its English text.
function translateElements(html) {
  const open = /<([a-z][a-z0-9]*)\b((?:[^>"]|"[^"]*")*?)\sdata-en="([^"]*)"((?:[^>"]|"[^"]*")*)>/g;
  let out = '', at = 0, m;
  while ((m = open.exec(html))) {
    const [tag, name, before, english, after] = m;
    const inner = open.lastIndex;
    const same = new RegExp(`<(/?)${name}\\b(?:[^>"]|"[^"]*")*>`, 'g');
    same.lastIndex = inner;
    let depth = 1, close;
    while (depth && (close = same.exec(html))) depth += close[1] ? -1 : 1;
    if (depth) throw new Error('build-en: unclosed ' + tag);
    // Event titles keep the Spanish: event-calendar.js builds stable calendar ids from it
    const es = /class="event-title"/.test(before + after) ? ` data-es="${attr(html.slice(inner, close.index))}"` : '';
    out += html.slice(at, m.index) + tag.slice(0, -1) + es + '>' + decode(english);
    at = open.lastIndex = close.index;
  }
  return out + html.slice(at);
}

function translateAttributes(html) {
  const swap = (data, name) => {
    html = html.replace(new RegExp(`<[a-z](?:[^>"]|"[^"]*")*\\s${data}="([^"]*)"(?:[^>"]|"[^"]*")*>`, 'g'),
      (tag, english) => tag.replace(new RegExp(`(\\s${name}=)"[^"]*"`), (_, k) => `${k}"${english}"`));
  };
  swap('data-en-label', 'aria-label');
  swap('data-en-alt', 'alt');
  swap('data-en-title', 'title');
  swap('data-en-placeholder', 'placeholder');
  return html;
}

function translateGraph(json, page) {
  const data = JSON.parse(json);
  const url = HOST + enPath(page === 'index' ? '/' : '/' + page);
  for (const node of data['@graph']) {
    if (node['@type'] === 'BreadcrumbList') {
      for (const item of node.itemListElement) {
        item.name = need(CRUMBS[item.name], 'breadcrumb ' + item.name);
        item.item = pageLink(item.item);
      }
    } else if (node['@type'] === 'Event') {
      // A missing translation must not block a deploy; tests/en.test.cjs catches it
      if (EVENTS[node.name]) node.description = EVENTS[node.name];
      else { delete node.description; console.warn('build-en: no English text for event ' + node.name); }
      node.url = url;
    } else if (String(node['@id']).endsWith('#webpage')) {
      Object.assign(node, { '@id': url + '#webpage', url, name: PAGES[page].title, description: PAGES[page].description, inLanguage: 'en' });
    } else if (String(node['@id']).endsWith('#church')) {
      node.description = CHURCH;
    }
  }
  return JSON.stringify(data, null, 2);
}

function translateHead(head, page) {
  const { title, description } = PAGES[page];
  const url = HOST + enPath(page === 'index' ? '/' : '/' + page);
  const set = (key, value) => {
    head = head.replace(new RegExp(`(<meta (?:name|property)="${key}" content=)"[^"]*"`), (_, k) => `${k}"${attr(value)}"`);
  };
  head = head.replace(/<title>[^<]*/, () => '<title>' + title)
    .replace(/(<link rel="canonical" href=)"[^"]*"/, (_, k) => `${k}"${url}"`);
  for (const key of ['description', 'og:description', 'twitter:description']) set(key, description);
  for (const key of ['og:title', 'twitter:title']) set(key, title);
  set('og:url', url);
  set('og:locale', 'en_US');
  set('og:locale:alternate', 'es_US');
  set('og:image:alt', 'Worship at Somos Reino');
  return head.replace(/(<script type="application\/ld\+json">\n)([\s\S]*?)(\n\s*<\/script>)/,
    (_, a, json, b) => a + translateGraph(json, page) + b);
}

function translate(html, page) {
  const split = html.indexOf('</head>');
  const head = translateHead(html.slice(0, split), page);
  // Leave the inline scripts alone; they follow <html lang>
  const body = html.slice(split).split(/(<script>[\s\S]*?<\/script>)/).map(part => {
    if (part.startsWith('<script>')) return part;
    return translateAttributes(translateElements(part))
      .replace(/(<a\b(?:[^>"]|"[^"]*")*?\shref=)"([^"]*)"/g, (all, k, href) => {
        const to = pageLink(href);
        return to ? `${k}"${to}"` : all;
      });
  }).join('');
  return (head + body)
    .replace('<html lang="es">', '<html lang="en">')
    // Image paths are relative in the Spanish pages; these live one level down
    .replace(/((?:src|srcset|href|data-d|data-m)="|url\(')([\w-]+\.(?:png|jpg|webp|ico))/g, '$1/$2');
}

function build(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const page of names) {
    const html = fs.readFileSync(path.join(root, page + '.html'), 'utf8');
    fs.writeFileSync(path.join(outDir, page + '.html'), translate(html, page));
  }
}

module.exports = { build, names };
if (require.main === module) {
  build(path.join(root, 'en'));
  console.log(`Built ${names.length} English pages in en/`);
}
