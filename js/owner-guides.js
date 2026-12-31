(() => {
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

  // No values entered in the calculator are sent to analytics.
  document.querySelectorAll("[data-calc]").forEach(panel => {
    const inputs = [...panel.querySelectorAll("input")];
    const output = panel.querySelector("output");
    const render = () => {
      if (inputs.some(field => !field.validity.valid)) {
        output.textContent = "Check the highlighted fields. Use positive feet and nonnegative dollar amounts.";
        return;
      }
      const values = Object.fromEntries(inputs.map(field => [field.name, field.valueAsNumber]));
      const detail = panel.dataset.calc === "detail";
      const total = detail
        ? Math.max(values.length * values.rate, values.minimum) + values.fees
        : values.upkeep + 12 * values.storage + values.other;
      if (!Number.isFinite(total)) {
        output.textContent = "Please enter smaller amounts.";
        return;
      }
      output.textContent = detail
        ? usd.format(total) + " before tax"
        : usd.format(total) + " per year · " + usd.format(total / 12) + " per month";
    };
    panel.addEventListener("input", render);
    panel.addEventListener("change", () => {
      window.gtag?.("event", "guide_calculator_used", { calculator: panel.dataset.calc });
    }, { once: true });
    panel.querySelector("button").addEventListener("click", () => {
      inputs.forEach(field => { field.value = field.defaultValue; });
      render();
    });
    render();
    panel.hidden = false;
  });

  const checks = [...document.querySelectorAll(".launch-check input")];
  if (!checks.length) return;
  const print = document.createElement("button");
  print.type = "button";
  print.className = "guide-print";
  print.textContent = "Print checklist";
  print.addEventListener("click", () => window.print());
  document.querySelector("#checklist").after(print);
  function checkProgress() {
    if (checks.every(field => field.checked)) {
      window.gtag?.("event", "guide_checklist_complete");
      document.removeEventListener("change", checkProgress);
    }
  }
  document.addEventListener("change", checkProgress);
})();
