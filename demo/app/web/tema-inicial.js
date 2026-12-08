(function () {
  var t = null; try { t = localStorage.getItem('cortante.tema'); } catch (e) {}
  var d = document.documentElement;
  if (t === 'claro') d.dataset.theme = 'light'; else if (t === 'sistema') delete d.dataset.theme; else d.dataset.theme = 'dark';
  var oscuro = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = oscuro ? '#14181a' : '#f3f4f1';
  try { if (localStorage.getItem('cortante.lateral') === 'plegado' && document.querySelector('link[rel="manifest"]')) d.dataset.lateral = 'plegado'; } catch (e) {}
})();
