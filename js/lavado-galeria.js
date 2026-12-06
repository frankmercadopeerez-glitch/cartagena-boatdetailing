(() => {
  const dialog = document.querySelector('#visor');
  if (!dialog?.showModal) return;
  const enlarged = dialog.querySelector('#visor-img');
  const label = dialog.querySelector('#visor-caption');
  let origin;
  document.querySelectorAll('a.photo').forEach(link => {
    link.addEventListener('click', event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      origin = link;
      const photo = link.querySelector('img');
      const text = photo.alt;
      enlarged.width = Number(photo.getAttribute('width'));
      enlarged.height = Number(photo.getAttribute('height'));
      enlarged.alt = text;
      enlarged.src = link.href;
      label.textContent = text;
      dialog.showModal();
    });
  });
  dialog.addEventListener('close', () => {
    enlarged.removeAttribute('src');
    origin?.focus({preventScroll: true});
  });
})();
