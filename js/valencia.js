(() => {
  const form = document.getElementById("solicitud");
  if (!form) return;
  const paid = new URLSearchParams(location.search).get("utm_campaign") === "valencia_lavado_7d";
  const start = "Hola, quiero un presupuesto para la limpieza de mi barco en Valencia" + (paid ? " (anuncio de Meta)" : "") + ".";
  const wa = msg => "https://wa.me/573044301112?text=" + encodeURIComponent(msg);
  const fast = document.getElementById("directo");
  fast.href = wa(start + " ¿Qué fotos necesitáis para valorar el lavado?");
  form.addEventListener("submit", event => {
    event.preventDefault();
    const fields = form.elements;
    const parts = [start, "Puerto: " + fields.puerto.value.trim(), "Eslora: " + fields.eslora.value.trim() + " m", "Situación: " + fields.situacion.value, "Me interesa: " + fields.zonas.value];
    if (fields.zonas.selectedIndex === 3 && fields.situacion.selectedIndex !== 1) parts.push("Necesito valorar la limpieza inferior una vez que el barco esté en seco.");
    location.assign(wa(parts.join("\n")));
  });
})();
