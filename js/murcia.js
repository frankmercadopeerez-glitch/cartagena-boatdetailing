(() => {
  const form = document.getElementById('solicitud');
  const { puerto, eslora, situacion, zonas, fecha } = form.elements;
  const params = new URLSearchParams(location.search);
  const paid = params.get('utm_source') === 'meta' && params.get('utm_term') === 'cartagena_murcia';
  const intro = 'Hola, quiero consultar disponibilidad para limpiar mi barco en la zona de Cartagena y La Manga (Murcia, España).' + (paid ? ' He visto el anuncio en Meta.' : '');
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
    const parts = [intro, 'Puerto: ' + puerto.value.trim(), 'Eslora: ' + eslora.value.trim() + ' m',
      'Situación: ' + situacion.value, 'Limpieza: ' + zonas.selectedOptions[0].text];
    if (fecha.value.trim()) parts.push('Fecha orientativa: ' + fecha.value.trim());
    if (!notice.hidden) parts.push('Quiero valorar los bajos cuando la embarcación esté en seco.');
    location.assign(wa(parts.join('\n')));
  });
})();
