// jisong.dev theme.js와 같은 규칙: localStorage 'scheme' = auto | light | dark
(() => {
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  let mode = 'auto';
  try { mode = localStorage.getItem('scheme') || mode; } catch {}
  function apply() {
    root.dataset.theme = mode === 'auto' ? (system.matches ? 'dark' : 'light') : mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = root.dataset.theme === 'dark' ? '#101522' : '#ffffff';
  }
  apply();
  system.addEventListener('change', apply);
  window.voicegrapeSetScheme = (next) => {
    mode = next;
    try { localStorage.setItem('scheme', mode); } catch {}
    apply();
  };
  window.voicegrapeScheme = () => mode;
})();
