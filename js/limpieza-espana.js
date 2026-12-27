(() => {
  const form = document.getElementById('solicitud');
  const { puerto, eslora, situacion, zonas, fecha } = form.elements;
  const params = new URLSearchParams(location.search);
  const paid = params.get('utm_source') === 'meta' && params.get('utm_term') === form.dataset.campaignTerm;
  const en = document.documentElement.lang.startsWith('en');
  const langLink = document.querySelector('[data-language]');
  if (paid && langLink) {
    const other = new URL(langLink.href);
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
      if (params.has(key)) other.searchParams.set(key, params.get(key));
    }
    langLink.href = other.href;
  }
  const intro = form.elements.namedItem('text').value + (paid ? (en ? ' I saw your ad on Meta.' : ' He visto el anuncio en Meta.') : '');
  const wa = text => form.action + '?text=' + encodeURIComponent(text);
  document.getElementById('directo').href = wa(intro);
  document.querySelectorAll('[data-puerto]').forEach(link => {
    link.addEventListener('click', () => {
      puerto.value = link.dataset.puerto;
      (puerto.value ? eslora : puerto).focus({ preventScroll: true });
    });
  });
  const notice = document.getElementById('aviso');
  const update = () => {
    notice.hidden = zonas.value !== 'bajos' || situacion.selectedIndex === 1;
  };
  form.addEventListener('change', update);
  window.addEventListener('pageshow', update);
  update();
  form.addEventListener('submit', event => {
    event.preventDefault();
    const parts = [intro, (en ? 'Marina: ' : 'Puerto: ') + puerto.value.trim(), (en ? 'Length: ' : 'Eslora: ') + eslora.value.trim() + ' m',
      (en ? 'Boat location: ' : 'Situación: ') + situacion.value, (en ? 'Cleaning: ' : 'Limpieza: ') + zonas.selectedOptions[0].text];
    if (fecha.value.trim()) parts.push((en ? 'Preferred date: ' : 'Fecha orientativa: ') + fecha.value.trim());
    if (!notice.hidden) parts.push(en ? 'Please quote for bottom cleaning once the boat is ashore.' : 'Quiero valorar los bajos cuando la embarcación esté en seco.');
    location.assign(wa(parts.join('\n')));
  });
})();
