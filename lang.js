// The URL decides the language: / is Spanish, /en is English (built from the
// Spanish pages by scripts/build-en.cjs). A visitor who chose English is sent
// to the English page. Crawlers have no saved choice, so they see both.
(function () {
  var KEY = 'somos-reino-lang';
  var english = /^\/en(\/|$)/.test(location.pathname);

  function url(lang) {
    var path = location.pathname.replace(/^\/en(?=\/|$)/, '') || '/';
    if (lang === 'en') path = path === '/' ? '/en' : '/en' + path;
    return path + location.search + location.hash;
  }

  window.SomosLang = {
    // replace(), so Back doesn't bounce through the other language
    go: function (lang) {
      try { localStorage.setItem(KEY, lang); } catch (e) {}
      if ((lang === 'en') !== english) location.replace(url(lang));
    }
  };

  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) {}
  if (saved === 'en' && !english) location.replace(url('en'));
})();
